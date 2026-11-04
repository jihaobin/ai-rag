import path from "node:path";
import { readdir } from "node:fs/promises";
import { Document } from "@langchain/classic/document";
import { chunkDocuments, DEFAULT_CHUNK, RECORD_CHUNK } from "./chunk.ts";
import { extensionOf, specFor, specForMime, supportedExtensions } from "./registry.ts";
import type { ChunkOptions, ContentKind, IngestResult, Source } from "./types.ts";

/**
 * 摄取入口：一个文件进去，标准化的块出来。
 *
 * 调用方只需要知道这一个函数。它不认识 PDF，也不认识 Excel——
 * 格式差异全部在注册表后面被吸收掉了。
 * 想加一种格式，调用方一行都不用改。
 */

export interface IngestOptions {
  /** 全局块长覆盖。不给就用各格式的默认值。 */
  chunk?: Partial<ChunkOptions>;
  /** 单个文件最多产出多少块。防止一个异常大的文件把向量库冲爆。 */
  maxChunksPerFile?: number;
  /** 某个文件失败时是否继续整批。默认 true。 */
  continueOnError?: boolean;
  /**
   * 中止后剩下的文件怎么填：一律是 `ok:false` + 明确的 reason。
   * 返回数组永远没有空洞——长度等于候选文件数，每个下标都是一个真实结果。
   */
}

/** 单文件摄取。失败不抛异常，而是返回 ok:false，让批量调度自己决定怎么处理。 */
export async function ingest(source: Source, options: IngestOptions = {}): Promise<IngestResult> {
  const name = source.kind === "path" ? source.path : source.displayName;
  const extension = extensionOf(name);

  const spec = extension ? specFor(extension) : specFromBlob(source);

  if (!spec) {
    return { ok: false, error: { source: name, reason: `不支持的格式: ${extension || "未知"}` } };
  }

  try {
    const documents = await spec.load(source);

    if (documents.length === 0) {
      // 空文档不是错误，但必须显式记下来，
      // 否则用户会以为文件已经入库，检索时却永远查不到
      return { ok: false, error: { source: name, reason: "文件里没有可提取的文本" } };
    }

    const chunk = resolveChunkOptions(spec.chunk, spec.kind, options.chunk);
    const chunks = await chunkDocuments(documents, spec.kind, chunk, name);

    const limited =
      options.maxChunksPerFile && chunks.length > options.maxChunksPerFile
        ? chunks.slice(0, options.maxChunksPerFile)
        : chunks;

    // 统一打上 sourceKind 和 format，入库之后不用回头找原始文件就能过滤
    const stamped = limited.map(
      (item) =>
        new Document({
          pageContent: item.pageContent,
          metadata: {
            ...item.metadata,
            format: item.metadata.format ?? extension.slice(1),
            kind: spec.kind,
          },
        }),
    );

    return {
      ok: true,
      value: {
        source: name,
        format: extension.slice(1) || spec.extensions[0]?.slice(1) || "unknown",
        kind: spec.kind,
        chunks: stamped,
      },
    };
  } catch (error) {
    return {
      ok: false,
      error: { source: name, reason: error instanceof Error ? error.message : String(error) },
    };
  }
}

/**
 * 批量摄取：逐文件推进，限制并发。
 *
 * 不并发把整个目录丢进 Promise.all，原因很实在：
 * PDF 解析是 CPU 密集且内存峰值很高，几百个文件同时开工会直接把进程压死。
 * 这里用一个极简的并发闸门，够用且不引入 p-limit 之类的额外依赖。
 */
export async function ingestDirectory(
  directory: string,
  options: IngestOptions & { concurrency?: number; recursive?: boolean } = {},
): Promise<IngestResult[]> {
  const files = await listFiles(directory, options.recursive ?? true);
  const concurrency = Math.max(1, options.concurrency ?? 4);

  const results: IngestResult[] = Array.from<IngestResult>({ length: files.length });
  let cursor = 0;

  const workers = Array.from({ length: Math.min(concurrency, files.length) }, async () => {
    // cursor++ 本身是同步的，JS 单线程下不会出现两个 worker 拿到同一个下标
    while (cursor < files.length) {
      const index = cursor;
      cursor += 1;
      const file = files[index];
      if (!file) continue;

      results[index] = await ingest({ kind: "path", path: file }, options);

      if (results[index]?.ok === false && options.continueOnError === false) {
        // 明确要求"出错就停"时，把闸门关死，后续 worker 看到 cursor 越界自然退出
        cursor = files.length;
      }
    }
  });

  await Promise.all(workers);

  // 关闸后剩下的下标从未被赋值，数组里会留下空洞（undefined）。
  // 空洞对调用方是陷阱：长度看着是对的，遍历时却炸在 r.ok 上。
  // 这里显式填成"未处理"的失败结果——它们是真实状态（没跑过，不是成功了），
  // 而不是让 undefined 冒充一个元素。
  for (let index = 0; index < files.length; index += 1) {
    if (results[index] !== undefined) continue;
    const file = files[index];
    results[index] = {
      ok: false,
      error: {
        source: file ?? "unknown",
        reason: "批量摄取已因前面的失败提前中止，此文件未处理",
      },
    };
  }

  return results;
}

function resolveChunkOptions(
  formatChunk: ChunkOptions | undefined,
  kind: ContentKind,
  override: Partial<ChunkOptions> | undefined,
): ChunkOptions {
  // 优先级：调用方显式指定 > 格式专属参数 > 形态默认值
  const base = formatChunk ?? (kind === "record" ? RECORD_CHUNK : DEFAULT_CHUNK);
  return {
    size: override?.size ?? base.size,
    overlap: override?.overlap ?? base.overlap,
  };
}

function specFromBlob(source: Source) {
  // 只有 Blob 才可能有 MIME；路径来源没有 MIME 可言，直接用扩展名
  if (source.kind !== "blob") return undefined;
  return source.blob.type ? specForMime(source.blob.type) : undefined;
}

async function listFiles(
  directory: string,
  recursive: boolean,
  acc: string[] = [],
): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const supported = new Set(supportedExtensions());

  for (const entry of entries) {
    const full = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      // 跳过常见的无关目录，否则 node_modules 会把整批任务拖死
      if (recursive && !/^(node_modules|\.git|dist|\.next|coverage)$/.test(entry.name)) {
        await listFiles(full, recursive, acc);
      }
      continue;
    }

    if (!entry.isFile()) continue;

    // 不支持的格式直接跳过，而不是记成一条失败。
    // "目录里有张 .png"不是错误，是正常情况。
    if (supported.has(extensionOf(entry.name))) acc.push(full);
  }

  return acc;
}
