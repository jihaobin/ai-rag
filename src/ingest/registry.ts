import type { FormatSpec } from "./types.ts";
import { createDelimitedLoader } from "./loaders/csv.ts";
import { createTextLoader } from "./loaders/text.ts";
import { createCodeLoader } from "./loaders/code.ts";
import { loadJson } from "./loaders/json.ts";
import { loadXlsx } from "./loaders/xlsx.ts";
import { loadPdf } from "./loaders/pdf.ts";
import { loadDocx } from "./loaders/docx.ts";
import { createDeckLoader } from "./loaders/pptx.ts";
import { createOfficeLoader } from "./loaders/office.ts";
import { loadHtml } from "./loaders/html.ts";

/**
 * 格式注册表：整个模块唯一需要改的地方。
 *
 * 新增一种格式 = 加一个 spec。不用碰切分、不用碰入口、不用碰批量调度。
 * 这正是把"格式"和"切法"拆开之后剩下的全部复杂度。
 *
 * 每一项都把同类扩展名归在一起，因为它们共享加载器和切分策略；
 * 按扩展名一个个复制粘贴 spec，等于把同一份知识写十遍，
 * 改一次块长要改十个地方，迟早改漏。
 */
export const FORMATS: readonly FormatSpec[] = [
  // ---- 表格类：一行一条记录，永远不切、不重叠 ----
  {
    extensions: [".csv"],
    kind: "record",
    load: createDelimitedLoader(","),
  },
  {
    extensions: [".tsv", ".tab"],
    kind: "record",
    load: createDelimitedLoader("\t"),
  },
  {
    extensions: [".xlsx", ".xlsm"],
    kind: "record",
    load: loadXlsx,
  },
  {
    extensions: [".jsonl", ".ndjson"],
    kind: "record",
    load: loadJson,
  },
  {
    extensions: [".json"],
    kind: "record",
    load: loadJson,
  },

  // ---- 正文类：先按页/章分开，再按长度切 ----
  {
    extensions: [".pdf"],
    kind: "prose",
    load: loadPdf,
  },
  {
    extensions: [".docx"],
    kind: "prose",
    load: loadDocx,
  },

  // ---- 演示类：加载器已按幻灯片切好，切分阶段不再动 ----
  {
    extensions: [".pptx"],
    kind: "unit",
    load: createDeckLoader("pptx"),
  },
  {
    extensions: [".odp"],
    kind: "unit",
    load: createDeckLoader("odp"),
  },

  // ---- 其余 Office / OpenDocument：按各自的结构边界切 ----
  {
    // ODS 是电子表格，按工作表断；ODT 是文本文档，按标题断。
    // 早先把两者塞进同一条 spec 共用 sheet 边界，
    // 结果是 ODT 里根本没有 sheet 概念，边界约束形同虚设。
    extensions: [".ods"],
    kind: "unit",
    load: createOfficeLoader({ format: "ods", boundary: "sheet" }),
  },
  {
    extensions: [".odt"],
    kind: "unit",
    load: createOfficeLoader({ format: "odt", boundary: "heading" }),
  },
  {
    extensions: [".rtf"],
    kind: "prose",
    load: createOfficeLoader({ format: "rtf", boundary: "heading" }),
  },
  {
    extensions: [".epub"],
    kind: "prose",
    load: createOfficeLoader({ format: "epub", boundary: "heading" }),
  },

  // ---- 结构化文本类：先按标题切节 ----
  {
    extensions: [".md", ".markdown"],
    kind: "markup",
    load: createTextLoader("markdown"),
  },
  {
    extensions: [".html", ".htm"],
    kind: "markup",
    load: loadHtml,
  },
  {
    extensions: [".rst", ".adoc", ".asciidoc"],
    kind: "markup",
    load: createTextLoader("markup"),
  },

  // ---- 源码类 ----
  {
    extensions: [
      ".ts",
      ".tsx",
      ".js",
      ".jsx",
      ".mjs",
      ".cjs",
      ".py",
      ".go",
      ".rs",
      ".java",
      ".c",
      ".h",
      ".cc",
      ".cpp",
      ".hpp",
      ".rb",
      ".php",
      ".swift",
      ".scala",
      ".sol",
      ".proto",
    ],
    kind: "code",
    load: createCodeLoader("source"),
  },

  // ---- 纯文本兜底 ----
  {
    extensions: [".txt", ".log", ".text"],
    kind: "prose",
    load: createTextLoader("text"),
  },
];

/**
 * 扩展名 → spec 的索引。
 *
 * 用 Map 而不是每次遍历数组：文件多的时候这是热路径，
 * 一万个文件乘上三十条 spec，白白做三十万次字符串比较。
 * 只在模块加载时建一次索引，之后查表是 O(1)。
 */
const BY_EXTENSION: ReadonlyMap<string, FormatSpec> = new Map(
  FORMATS.flatMap((spec) => spec.extensions.map((ext) => [ext, spec] as const)),
);

/** 无扩展名上传时，按 MIME 兜底到扩展名。 */
const EXTENSION_BY_MIME: Readonly<Record<string, string>> = {
  "text/csv": ".csv",
  "text/tab-separated-values": ".tsv",
  "application/pdf": ".pdf",
  "text/markdown": ".md",
  "application/json": ".json",
  "application/x-ndjson": ".jsonl",
  "text/html": ".html",
  "text/plain": ".txt",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
};

export function extensionOf(name: string): string {
  const match = /(\.[^./\\]+)$/.exec(name.toLowerCase());
  return match?.[1] ?? "";
}

export function specFor(extension: string): FormatSpec | undefined {
  return BY_EXTENSION.get(extension);
}

export function specForMime(mime: string): FormatSpec | undefined {
  const extension = EXTENSION_BY_MIME[mime.toLowerCase()];
  return extension ? BY_EXTENSION.get(extension) : undefined;
}

/** 暴露已支持的扩展名，做上传校验和文档展示时直接用，避免两处维护同一份清单。 */
export function supportedExtensions(): string[] {
  return [...BY_EXTENSION.keys()].sort();
}
