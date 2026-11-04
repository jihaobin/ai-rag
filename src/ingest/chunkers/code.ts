import { Document } from "@langchain/classic/document";
import { RecursiveCharacterTextSplitter } from "@langchain/classic/text_splitter";
import type { SupportedTextSplitterLanguage } from "@langchain/classic/text_splitter";
import type { ChunkOptions } from "../types.ts";

/**
 * 只登记库真正支持的语言。
 *
 * 早先这里想用 as never 把 kotlin、csharp 硬塞进去，
 * 那样能过编译，但运行时 fromLanguage 会拿到不存在语言的分隔符表，
 * 切出来的块毫无边界可言——编译器帮不上忙的错误，就不要用断言把它藏起来。
 * 库不认识的扩展名统一回退到通用分隔符，宁可粗一点，也不要假装精确。
 */
const LANGUAGE_BY_EXTENSION: Readonly<Record<string, SupportedTextSplitterLanguage>> = {
  ".ts": "js",
  ".tsx": "js",
  ".js": "js",
  ".jsx": "js",
  ".mjs": "js",
  ".cjs": "js",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".c": "cpp",
  ".h": "cpp",
  ".cc": "cpp",
  ".cpp": "cpp",
  ".hpp": "cpp",
  ".rb": "ruby",
  ".php": "php",
  ".swift": "swift",
  ".scala": "scala",
  ".sol": "sol",
  ".proto": "proto",
};

/**
 * 源码切分：沿函数、类、方法边界切，而不是按行数切。
 *
 * 一个只有半个函数体的块说明不了任何问题，还容易被误检索。
 * 源码块正文本身缺上下文，所以额外把文件路径和语言写进 metadata，
 * 命中后能立刻定位到是哪个文件的哪一段。
 */
export async function chunkCode(
  documents: Document[],
  options: ChunkOptions,
  extension: string,
): Promise<Document[]> {
  const language = LANGUAGE_BY_EXTENSION[extension];

  const splitter = language
    ? RecursiveCharacterTextSplitter.fromLanguage(language, {
        chunkSize: options.size,
        chunkOverlap: options.overlap,
      })
    : new RecursiveCharacterTextSplitter({
        chunkSize: options.size,
        chunkOverlap: options.overlap,
        keepSeparator: true,
      });

  const chunks = await splitter.splitDocuments(documents);

  return chunks.map(
    (chunk) =>
      new Document({ pageContent: chunk.pageContent, metadata: { ...chunk.metadata, language } }),
  );
}
