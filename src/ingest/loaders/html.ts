import { Document } from "@langchain/classic/document";
import { load } from "cheerio";
import { describeSource } from "./binary.ts";
import type { LoaderFn } from "../types.ts";

/**
 * HTML / HTM：先剥掉脚本样式，再按 h1–h3 切节。
 *
 * 关键在"先剥后切"。直接对源码按字符切，切点会落在 <script>、
 * 内联样式和导航菜单里，检索到的内容全是页脚版权和 CSS 变量。
 *
 * 标题层级同时写进 metadata 的 heading 字段，
 * 后面 markup 切分器会用它在每个子块开头重复标题，
 * 保证一块只有"点击下一步"的正文也能被读懂。
 */
export const loadHtml: LoaderFn = async (source) => {
  const html = source.kind === "path" ? await readFileText(source.path) : await source.blob.text();
  const $ = load(html);

  // 这些节点里的文字对检索没有价值，先整体删掉
  $("script, style, noscript, iframe, svg, form, nav, footer").remove();

  const sections: Document[] = [];
  let currentHeading = "";
  let buffer: string[] = [];

  const flush = () => {
    const text = buffer.join("\n").trim();
    if (text) {
      sections.push(
        new Document({
          // 标题只放 metadata，不拼进正文：
          // 后面的 markup 切分器会统一用它给每块补上下文，
          // 这里再拼一遍，同一行标题就会在块首重复两次。
          pageContent: text,
          metadata: {
            source: describeSource(source),
            format: "html",
            heading: currentHeading || undefined,
            title: $("title").first().text().trim() || undefined,
          },
        }),
      );
    }
    buffer = [];
  };

  // 只遍历正文语义节点，跳过 div/span 这类纯布局容器
  $("h1, h2, h3, p, li, td, pre, blockquote").each((_, element) => {
    const tag = element.tagName.toLowerCase();
    const text = $(element).text().replace(/\s+/g, " ").trim();
    if (!text) return;

    if (tag === "h1" || tag === "h2" || tag === "h3") {
      flush();
      currentHeading = text;
      return;
    }

    buffer.push(text);
  });
  flush();

  return sections;
};

async function readFileText(path: string): Promise<string> {
  const { readFile } = await import("node:fs/promises");
  return readFile(path, "utf8");
}
