import { readFile } from "node:fs/promises";
import { Document } from "@langchain/classic/document";
import { describeSource } from "./binary.ts";
import type { LoaderFn } from "../types.ts";

/**
 * 源码：整文件一块，交给 code 切分器沿函数边界切。
 *
 * 这里刻意不做任何语法解析。很多人一上来就想上 tree-sitter 抽 AST，
 * 但 RAG 要的是"能被检索到的代码片段"，不是完整的语义树；
 * 按语言分隔符递归切已经足够，还省掉编译原生模块的麻烦。
 */
export function createCodeLoader(format: string): LoaderFn {
  return async (source) => {
    const text =
      source.kind === "path" ? await readFile(source.path, "utf8") : await source.blob.text();
    const trimmed = text.trim();
    if (!trimmed) return [];

    return [
      new Document({
        pageContent: trimmed,
        metadata: { source: describeSource(source), format },
      }),
    ];
  };
}
