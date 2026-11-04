import { readFile } from "node:fs/promises";
import { Document } from "@langchain/classic/document";
import { describeSource } from "./binary.ts";
import type { LoaderFn } from "../types.ts";

/**
 * 纯文本 / Markdown / reST / AsciiDoc / 日志：整篇交给切分器。
 *
 * 这一族不需要专门的解析器——它们本来就是文本。
 * 但必须保留原样（不做任何"清洗"），因为 Markdown 的 # 标题、
 * reST 的下划线都是后面 markup 切分器要用的结构信号，
 * 在这里提前抹掉，等于把切分器唯一的抓手扔掉。
 */
export function createTextLoader(format: string): LoaderFn {
  return async (source) => {
    const text =
      source.kind === "path" ? await readFile(source.path, "utf8") : await source.blob.text();
    const trimmed = text.replace(/^\uFEFF/, "").trim();

    if (!trimmed) return [];

    return [
      new Document({
        pageContent: trimmed,
        metadata: { source: describeSource(source), format },
      }),
    ];
  };
}
