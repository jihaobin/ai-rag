/**
 * 可插拔的文档摄取模块。
 *
 * 对外只暴露两件事：ingest（单文件）、ingestDirectory（批量）。
 * 其余都是实现细节，调用方不该也不需要知道内部按扩展名分了几个加载器。
 */
export { ingest, ingestDirectory } from "./ingest.ts";
export type { IngestOptions } from "./ingest.ts";
export { FORMATS, extensionOf, specFor, supportedExtensions } from "./registry.ts";
export { DEFAULT_CHUNK, chunkDocuments } from "./chunk.ts";
export type {
  ChunkOptions,
  ContentKind,
  FormatSpec,
  IngestFailure,
  IngestOutcome,
  IngestResult,
  LoaderFn,
  Source,
} from "./types.ts";
