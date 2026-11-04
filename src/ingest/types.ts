import type { Document } from "@langchain/classic/document";

/**
 * 内容形态：决定"怎么切"，而不是"什么格式"。
 *
 * 这是整个模块最重要的一条分界线。PDF 和 DOCX 扩展名不同，
 * 但都是连续叙述的长文，切法一样；CSV 和 Excel 扩展名不同，
 * 但都是"一行一条记录"，切法也一样。
 * 如果按扩展名组织切分器，加十种格式就要写十套几乎相同的代码。
 */
export type ContentKind =
  /** 一行/一个对象就是一个完整事实，不能切、不能重叠 */
  | "record"
  /** 连续叙述的正文，按段落和长度切 */
  | "prose"
  /** 自带标题层级的结构化文本，先按标题切节再按长度切 */
  | "markup"
  /** 源码，沿函数/类边界切 */
  | "code"
  /** 一条消息/一页/一封邮件，天然就是一块 */
  | "unit";

/** 加载器读一个文件，产出标准 Document 数组。所有格式最终都收敛到这个签名。 */
export type LoaderFn = (source: Source) => Promise<Document[]>;

/**
 * 输入统一是"来源"，而不是散落的 string。
 * 上传场景没有真实路径，用 displayName 记住原始文件名，
 * 后面做引用和去重都靠它。
 */
export type Source =
  | { kind: "path"; path: string }
  | { kind: "blob"; blob: Blob; displayName: string };

/** 注册表里的一项：某组扩展名共用一个加载器、一个切分策略。 */
export interface FormatSpec {
  /** 该加载器认领的扩展名，一律小写带点 */
  extensions: readonly string[];
  kind: ContentKind;
  /**
   * 必须是函数而不是实例：真正的解析库要等到真的处理这类文件时才 import。
   * pdf-parse、mammoth 这类库体积大、初始化慢，
   * 在启动时全部加载会拖慢进程，也容易在某些环境下直接崩掉。
   */
  load: LoaderFn;
  /** 可选：覆盖该格式的切分参数 */
  chunk?: ChunkOptions;
}

/** 切分参数。record 类不读它，prose/markup 类才用。 */
export interface ChunkOptions {
  size: number;
  overlap: number;
}

/** 一次摄取的结果，调用方据此决定是入库还是报错。 */
export interface IngestOutcome {
  source: string;
  format: string;
  kind: ContentKind;
  chunks: Document[];
}

/**
 * 逐文件处理时可能失败，但不应中断整批。
 * 把失败当成一种正常结果返回，而不是抛异常冒泡到最外层。
 */
export interface IngestFailure {
  source: string;
  reason: string;
}

export type IngestResult = { ok: true; value: IngestOutcome } | { ok: false; error: IngestFailure };
