import { Document } from "@langchain/classic/document";
import { RecursiveCharacterTextSplitter } from "@langchain/classic/text_splitter";
import type { ChunkOptions } from "../types.ts";

/**
 * 记录切分：一条记录一块，默认不动。
 *
 * 表格里的每一行（一名学生、一张订单、一个商品）本身就是完整事实。
 * 如果按字符数硬切，会把"学号、姓名、四科成绩"拆到两块里，
 * 检索时命中的是半条记录，模型看到的名字和分数对不上。
 *
 * 只有极端长的单行（比如一个字段塞了几千字备注）才退化成内部再切，
 * 并且把标识字段复制到每一块开头，保证每一块都能独立读懂。
 */
export async function chunkRecords(
  documents: Document[],
  options: ChunkOptions,
  identifierKeys: readonly string[] = [],
): Promise<Document[]> {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: options.size,
    chunkOverlap: 0,
    keepSeparator: true,
  });

  const chunks: Document[] = [];

  for (const doc of documents) {
    if (doc.pageContent.length <= options.size) {
      chunks.push(doc);
      continue;
    }

    // 超长记录：切碎后每一块都带上标识，避免"孤儿块"。
    // 标识可能来自两处：加载器写进 metadata 的，或者正文里的 "学号: xxx" 行。
    // 只看 metadata 会漏掉 CSV/Excel 这种情况——它们的标识就在正文第一行，
    // 切碎后如果只留后半段备注，这一块就彻底失去归属。
    const prefix = buildIdentifierPrefix(doc, identifierKeys);

    const parts = await splitter.splitText(doc.pageContent);
    parts.forEach((part, index) => {
      // 前缀可能和这一块的开头重复（第一块一定重复），去掉，否则同一行出现两次
      const body = prefix && part.startsWith(prefix) ? part.slice(prefix.length).trim() : part;
      chunks.push(
        new Document({
          pageContent: prefix ? `${prefix}\n${body}` : body,
          metadata: { ...doc.metadata, part: index + 1, parts: parts.length },
        }),
      );
    });
  }

  return chunks;
}

/**
 * 组装标识前缀：先查 metadata，再回退到正文里形如 "学号: 20260001" 的行。
 *
 * 两条来源都要试，是因为"标识存在哪"取决于加载器：
 * 自己写的 CSV 加载器把它放在正文，数据库导出的记录可能放在 metadata。
 * 切分器不该被迫知道这些差异，所以在这里统一兜住。
 */
function buildIdentifierPrefix(doc: Document, identifierKeys: readonly string[]): string {
  const fromMetadata = identifierKeys
    .map((key) => doc.metadata[key])
    .filter((value): value is string => typeof value === "string" && value !== "");

  if (fromMetadata.length > 0) return fromMetadata.join(" ");

  // 正文形态："学号: 20260001"，取前几行里命中标识 key 的那些
  return doc.pageContent
    .split("\n")
    .slice(0, 5)
    .filter((line) =>
      identifierKeys.some((key) => line.startsWith(`${key}:`) || line.startsWith(`${key}：`)),
    )
    .join("\n");
}
