/**
 * 场景一：把整个目录灌进知识库。
 *
 * 这是最常用的一种用法——你有一堆资料（PDF 手册、Excel 报表、Word 文档、代码），
 * 想一次性全部变成可检索的块。
 *
 * 示例刻意把"摄取"和"入库"分成两步展示，因为这两件事的失败模式完全不同：
 * 摄取失败是"文件读不出来"，入库失败是"向量服务挂了"。
 * 混在一起写，出问题时你分不清该去查文件还是查数据库。
 *
 * 运行：vpx ./examples/01-ingest-directory.ts
 */
import path from "node:path";
import { ingestDirectory } from "../src/ingest/index.ts";

const SAMPLES = path.resolve(import.meta.dirname, "../data/samples");

async function main() {
  const started = performance.now();

  const results = await ingestDirectory(SAMPLES, {
    // 并发度：PDF 解析是 CPU 密集的，开太高反而更慢
    concurrency: 4,
    // 单文件块数上限，防止一个异常大的文件把向量库冲爆
    maxChunksPerFile: 2000,
    // 块长覆盖：不传就用各格式的默认值
    // chunk: { size: 400, overlap: 60 },
  });

  const elapsed = Math.round(performance.now() - started);

  const succeeded = results.filter((result) => result.ok);
  const failed = results.filter((result) => !result.ok);
  const totalChunks = succeeded.reduce((sum, result) => sum + result.value.chunks.length, 0);

  console.log(`扫描 ${results.length} 个可识别文件，耗时 ${elapsed}ms`);
  console.log(`成功 ${succeeded.length} 个，产出 ${totalChunks} 块；失败 ${failed.length} 个\n`);

  console.log("按格式汇总：");
  const byFormat = new Map<string, { files: number; chunks: number }>();
  for (const result of succeeded) {
    const entry = byFormat.get(result.value.format) ?? { files: 0, chunks: 0 };
    entry.files += 1;
    entry.chunks += result.value.chunks.length;
    byFormat.set(result.value.format, entry);
  }

  for (const [format, entry] of [...byFormat].sort(([a], [b]) => a.localeCompare(b))) {
    console.log(
      `  ${format.padEnd(10)} ${String(entry.files).padStart(2)} 个文件  ${String(entry.chunks).padStart(4)} 块`,
    );
  }

  if (failed.length > 0) {
    console.log("\n失败明细（这些是预期内的，见脚本末尾说明）：");
    for (const result of failed) {
      console.log(
        `  ${path.relative(SAMPLES, result.error.source).padEnd(22)} ${result.error.reason}`,
      );
    }
  }

  // ---------------------------------------------------------------------
  // 接下来本来应该是"入库"：
  //
  //   const vectorStore = new MemoryVectorStore(embeddings);
  //   await vectorStore.addDocuments(succeeded.flatMap((r) => r.ok ? r.value.chunks : []));
  //
  // 这里不真的调用 embedding 接口，因为示例要能离线跑。
  // 但请注意每个 chunk 的 metadata 已经带齐了入库需要的定位信息，
  // 直接透传给向量库即可，不用再回头读原文件。
  // ---------------------------------------------------------------------

  const sample = succeeded[0]?.value.chunks[0];
  console.log("\n一个块的完整内容示例：");
  console.log("  pageContent:", JSON.stringify(sample?.pageContent.slice(0, 60) + "..."));
  console.log("  metadata:   ", JSON.stringify(sample?.metadata));

  // 两个预期的失败：
  // - empty.txt：格式支持但内容为空，模块会明确报"没有可提取的文本"，
  //   而不是悄悄返回 0 块让你以为入库成功了。
  // - unsupported.png：不支持的格式。注意它没有出现在失败列表里——
  //   ingestDirectory 在扫描阶段就把它滤掉了，因为"目录里有张图片"不是错误。
  //   只有直接 ingest 一个 png 路径时才会报错。
}

await main();
