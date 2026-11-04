import { readFile } from "node:fs/promises";
import { Document } from "@langchain/classic/document";
import { describeSource } from "./binary.ts";
import type { LoaderFn } from "../types.ts";

/**
 * Word（docx / doc）：取正文，段落结构保留。
 *
 * 用 mammoth 的 extractRawText，而不是转成 HTML 再扒文本。
 * 后者会把样式、项目符号、图片 alt 混进正文，向量库拿到的是一堆标签残渣。
 *
 * docx 里没有可靠的"页"概念（分页是渲染期决定的），
 * 所以定位信息只有来源文件和章节标题，页码交给切分后的 heading 字段承担。
 */
export const loadDocx: LoaderFn = async (source) => {
  const { extractRawText } = await import("mammoth");

  const buffer =
    source.kind === "path"
      ? await readFile(source.path)
      : Buffer.from(await source.blob.arrayBuffer());

  const { value } = await extractRawText({ buffer });
  const text = value.trim();

  if (!text) return [];

  return [
    new Document({
      pageContent: text,
      metadata: { source: describeSource(source), format: "docx" },
    }),
  ];
};
