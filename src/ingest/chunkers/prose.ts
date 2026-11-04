import { Document } from "@langchain/classic/document";
import { RecursiveCharacterTextSplitter } from "@langchain/classic/text_splitter";
import type { ChunkOptions } from "../types.ts";

/**
 * 长文切分：先按自然断点递归切，再补上"块在原文中的位置"。
 *
 * 关键点不是参数，而是用 splitDocuments 而不是 splitText。
 * splitDocuments 会把每条输入 Document 的 metadata（页码、工作表名、来源）
 * 复制到切出来的每一块上；如果先把所有正文拼成一个字符串再切，
 * 这些定位信息全部丢失，后面回答就无法引用原文。
 */
export async function chunkProse(
  documents: Document[],
  options: ChunkOptions,
): Promise<Document[]> {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: options.size,
    chunkOverlap: options.overlap,
    // 保留分隔符，否则段落之间会被粘成一行，中文尤其明显
    keepSeparator: true,
  });

  return splitter.splitDocuments(documents);
}
