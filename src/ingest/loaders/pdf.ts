import { readFile } from "node:fs/promises";
import { Document } from "@langchain/classic/document";
import { describeSource } from "./binary.ts";
import type { LoaderFn } from "../types.ts";

/**
 * PDF：一页一块，页码写进 metadata。
 *
 * 用 pdf-parse 而不是 officeparser，因为 PDF 最需要的定位是"第几页"，
 * 用户拿着答案去翻原文时翻的是页，不是字符偏移。
 *
 * 注意扫描版 PDF 这里读不出任何文字（它是图片），
 * 那种文件必须先过 OCR，不属于纯文本管线的范围。
 */
export const loadPdf: LoaderFn = async (source) => {
  const { PDFParse } = await import("pdf-parse");

  const buffer =
    source.kind === "path"
      ? await readFile(source.path)
      : Buffer.from(await source.blob.arrayBuffer());
  const sourceName = describeSource(source);

  const parser = new PDFParse({ data: new Uint8Array(buffer) });

  try {
    const result = await parser.getText();

    // 空页（纯图片页）直接跳过，否则会往向量库里塞一堆空白块
    return result.pages
      .filter((page) => page.text.trim().length > 0)
      .map(
        (page) =>
          new Document({
            pageContent: page.text.trim(),
            metadata: {
              source: sourceName,
              format: "pdf",
              page: page.num,
              totalPages: result.total,
            },
          }),
      );
  } finally {
    // 必须显式释放，pdf-parse 会缓存解析状态，批量处理时不释放会持续吃内存
    await parser.destroy();
  }
};
