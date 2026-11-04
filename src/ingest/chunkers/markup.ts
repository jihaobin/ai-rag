import { Document } from "@langchain/classic/document";
import { RecursiveCharacterTextSplitter } from "@langchain/classic/text_splitter";
import type { ChunkOptions } from "../types.ts";

/** 匹配 Markdown、HTML 注释标记、reST 三类常见标题行，保留标题层级用于拼回上下文。 */
const HEADING_PATTERNS = [
  /^(#{1,6})\s+(.+)$/, // Markdown
  /^(=+|-+)$/, // reST 下划线（跟随上一行标题文本）
];

interface Section {
  heading: string;
  body: string;
}

/**
 * 结构化文本（Markdown / HTML 转文本 / reST）先按标题切节，再按长度切。
 *
 * 为什么不能直接按长度切：一份手册的"安装"章和第 3 章正文如果被切成同一块，
 * 检索命中后模型看到的是两段不相干内容的拼接，答案会串味。
 * 先切节，等于借用文档作者已经标好的语义边界。
 *
 * 切完之后每个子块开头都重复本节标题。这是必须的：
 * 一段只有"点击下一步"的正文单独拿出来没有任何检索价值，
 * 补上"安装 > Windows"才知道它在说什么。
 */
export async function chunkMarkup(
  documents: Document[],
  options: ChunkOptions,
): Promise<Document[]> {
  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: options.size,
    chunkOverlap: options.overlap,
    keepSeparator: true,
  });

  const chunks: Document[] = [];

  for (const doc of documents) {
    for (const section of splitSections(doc.pageContent)) {
      // 只有标题没有正文的节（目录行、分隔标题）不产生块。
      // 单独一个"故障排查"四个字进向量库，只会污染检索结果。
      if (!section.body) continue;

      // 加载器可能已经带了自己的 heading（比如 HTML 的 h1），
      // 这里不能直接覆盖成 undefined，否则那层信息就丢了
      const heading =
        section.heading || (typeof doc.metadata.heading === "string" ? doc.metadata.heading : "");

      if (section.body.length <= options.size) {
        chunks.push(
          new Document({
            pageContent: withHeading({ heading, body: section.body }),
            metadata: { ...doc.metadata, heading: heading || undefined },
          }),
        );
        continue;
      }

      const parts = await splitter.splitText(section.body);
      parts.forEach((part, index) => {
        chunks.push(
          new Document({
            pageContent: withHeading({ heading, body: part }),
            metadata: {
              ...doc.metadata,
              heading: heading || undefined,
              part: index + 1,
              parts: parts.length,
            },
          }),
        );
      });
    }
  }

  return chunks;
}

function splitSections(text: string): Section[] {
  const lines = text.split("\n");
  const sections: Section[] = [];
  let heading = "";
  let body: string[] = [];

  const flush = () => {
    const joined = body.join("\n").trim();
    if (joined || heading) sections.push({ heading, body: joined });
    body = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    const atx = HEADING_PATTERNS[0]?.exec(line);
    const underline = HEADING_PATTERNS[1]?.exec(line);

    if (atx) {
      flush();
      heading = atx[2]?.trim() ?? "";
      continue;
    }

    // reST / setext 风格：上一行是标题文本，本行是 ==== 或 ---- 下划线。
    //
    // 判据必须是"正文的最后一行就是标题文本"，不能只看"有没有出现过标题"：
    // 早先用 !heading 做条件，导致第一节之后的所有下划线标题都不再被识别，
    // 整篇文档被并成一节（reST 语料因此一直是错的）。
    // 也不能只看"紧邻上一行非空"，因为标题行可能已被 atx 分支消费掉。
    //
    // 下划线前面若是空行，它是 Markdown 的水平分割线而不是标题——
    // body 最后一项为空串时正好把这种情况排除掉。
    if (underline && body.length > 0 && (body[body.length - 1] ?? "").trim() !== "") {
      const titleIndex = body.length - 1;
      const title = (body[titleIndex] ?? "").trim();
      // 标题行从正文里摘出去，先把上一节收尾，再以它开新节
      body = body.slice(0, titleIndex);
      flush();
      heading = title;
      continue;
    }

    body.push(line);
  }

  flush();
  return sections.filter((section) => section.heading || section.body);
}

function withHeading(section: Section): string {
  return section.heading ? `${section.heading}\n${section.body}` : section.body;
}
