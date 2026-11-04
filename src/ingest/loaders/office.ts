import { Document } from "@langchain/classic/document";
import type { LoaderFn, Source } from "../types.ts";
import { describeSource, readBinary } from "./binary.ts";

/**
 * 其余 Office / OpenDocument 格式：按各自的结构边界切。
 *
 * 覆盖 ODT、ODS、RTF、EPUB。它们的差异在解压和 XML 布局上，
 * 但对 RAG 来说共性更重要：内部都带明确的结构边界
 * （一个章节、一张工作表、一个标题）。
 *
 * 这里踩过两个坑，都记在代码里，因为它们不是显而易见的：
 *
 * 坑一：officeparser 的 `splitBy` 只保证"块不跨边界"，不等于"一段一块"。
 * 一份 4 页 PPTX 用 splitBy:"slide" 会切出 23 块——标题、每条要点、页码各成一块。
 * 一条"汇报单位：教务处"单独进向量库既检索不到也读不懂是谁的。
 * 所以这里的做法是：先拿到按边界切好的碎片，再自己归组。
 *
 * 坑二：这些格式产出的块里，标题文字已经包含在正文中
 * （`closestHeading` 只是同名的元数据副本）。所以它们不能再交给
 * markup 切分器——那会按标题再拼一次，得到"开课前准备 / 开课前准备 / 正文"。
 * 在这里直接声明 unit 形态，让切分阶段原样通过。
 */

/** 结构边界。officeparser 只对相应格式生效，不适用时会被忽略。 */
export type StructureBoundary = "page" | "slide" | "sheet" | "heading" | "paragraph";

export function createOfficeLoader(options: {
  format: string;
  boundary: StructureBoundary;
  maxChunkSize?: number;
}): LoaderFn {
  return async (source: Source) => {
    const { parseOffice } = await import("officeparser");

    // 统一走 buffer：它同时对路径和 Blob 两种来源成立，省掉按格式分叉
    const ast = await parseOffice(new Uint8Array(await readBinary(source)));

    const { value: fragments } = await ast.to("chunks", {
      chunksConfig: {
        strategy: "document-structure",
        splitBy: options.boundary,
        // 给一个很大的上限：页内的合并由下面的归组负责，
        // 这里先别因为超长而把同一页的内容提前切碎
        maxChunkSize: options.maxChunkSize ?? 20000,
      },
    });

    const pieces = fragments
      .map((fragment) => ({
        text: fragment.text.trim(),
        heading: fragment.metadata.closestHeading?.trim(),
        page: fragment.metadata.pageNumber,
        slide: fragment.metadata.slideNumber,
        sheet: fragment.metadata.sheetName,
      }))
      .filter((piece) => piece.text.length > 0);

    return groupByBoundary(pieces, options.boundary).map(
      (group) =>
        new Document({
          pageContent: dedupeHeading(group.lines, group.heading),
          metadata: {
            source: describeSource(source),
            format: options.format,
            heading: group.heading,
            page: group.page,
            slide: group.slide,
            sheet: group.sheet,
          },
        }),
    );
  };
}

interface Piece {
  text: string;
  heading?: string;
  page?: number;
  slide?: number;
  sheet?: string;
}

interface Group {
  heading?: string;
  page?: number;
  slide?: number;
  sheet?: string;
  lines: string[];
}

/**
 * 按边界归组：同一边界内的所有碎片合并成一块。
 *
 * 关键在于"什么算换了一组"：
 * - page / slide / sheet 有明确的编号，编号变了就换组；
 * - heading 没有编号，只能比较标题文本，标题变了就换组。
 *
 * 这一步如果只靠 officeparser 的 splitBy，拿到的是碎片而不是整段，
 * 所以才需要在这里补上。
 */
function groupByBoundary(pieces: Piece[], boundary: StructureBoundary): Group[] {
  const groups: Group[] = [];
  let current: Group | undefined;

  for (const piece of pieces) {
    const boundaryKey = boundaryOf(piece, boundary);
    const currentKey = current ? boundaryOf(current, boundary) : undefined;

    // 用 !== 而不是"有值才换"：否则第一块的 key 为空时会把一切并成一组
    if (!current || boundaryKey !== currentKey) {
      current = {
        heading: piece.heading,
        page: piece.page,
        slide: piece.slide,
        sheet: piece.sheet,
        lines: [],
      };
      groups.push(current);
    }

    current.lines.push(piece.text);
  }

  return groups;
}

/** 取出该边界对应的分组键。没有值就用 undefined，让整篇合成一组而不是每块一组。 */
function boundaryOf(
  source: { heading?: string; page?: number; slide?: number; sheet?: string },
  boundary: StructureBoundary,
): string | number | undefined {
  switch (boundary) {
    case "page":
      return source.page;
    case "slide":
      return source.slide;
    case "sheet":
      return source.sheet;
    case "heading":
    case "paragraph":
    default:
      return source.heading;
  }
}

/**
 * 去掉重复的标题行。
 *
 * officeparser 产出的块正文里通常已经带了自己的标题，metadata 里也有一份。
 * 归组后容易出现"标题 / 标题 / 正文"。这里只删开头那些与 heading 完全相同的行，
 * 不动正文里的其他内容。
 */
function dedupeHeading(lines: string[], heading: string | undefined): string {
  if (!heading) return lines.join("\n");

  const rest = [...lines];
  while (rest.length > 1 && rest[0]?.trim() === heading) rest.shift();

  return rest.join("\n");
}
