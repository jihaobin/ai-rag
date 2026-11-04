import { Document } from "@langchain/classic/document";
import type { LoaderFn } from "../types.ts";
import { describeSource } from "./binary.ts";

/**
 * Excel：一行一条记录，同时按工作表分开。
 *
 * 一张工作簿通常有好几个 sheet（一年级、二年级……），
 * 跨 sheet 的记录混在一起没有任何意义，所以每行都要标上 sheet。
 *
 * 这里用 exceljs 而不是 officeparser：officeparser 会把整本工作簿压成
 * 一段文本，行结构就没了；而表格数据的检索价值恰恰在行。
 */
export const loadXlsx: LoaderFn = async (source) => {
  // 延迟 import：exceljs 体积不小，只有真的遇到表格文件时才加载
  const { default: ExcelJS } = await import("exceljs");

  const workbook = new ExcelJS.Workbook();
  if (source.kind === "path") {
    await workbook.xlsx.readFile(source.path);
  } else {
    await workbook.xlsx.load(await source.blob.arrayBuffer());
  }

  const documents: Document[] = [];

  workbook.eachSheet((sheet) => {
    // 第一行作表头。exceljs 的 row.values 是 1 基数组，第 0 位永远空着
    const headers = readHeader(sheet.getRow(1).values);

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return; // 表头本身不是数据

      const lines: string[] = [];
      for (const [column, header] of headers) {
        const value = cellToText(row.getCell(column).value);
        if (value) lines.push(`${header}: ${value}`);
      }

      // 整行都空就跳过，Excel 里大量存在这种空行
      if (lines.length === 0) return;

      documents.push(
        new Document({
          pageContent: lines.join("\n"),
          metadata: {
            source: describeSource(source),
            format: "xlsx",
            sheet: sheet.name,
            row: rowNumber,
          },
        }),
      );
    });
  });

  return documents;
};

/**
 * 把 1 基的 values 数组转成 [列号, 表头文字] 列表。
 *
 * 用 Map 而不是直接拿数组下标，是因为中间可能有空列：
 * 直接按 index 走会把后面的列整体错位一格，成绩全挂到别人的名字下面。
 */
function readHeader(values: unknown): Array<[number, string]> {
  if (!Array.isArray(values)) return [];

  const headers: Array<[number, string]> = [];
  for (let column = 1; column < values.length; column += 1) {
    const text = cellToText(values[column]);
    if (text) headers.push([column, text]);
  }
  return headers;
}

/**
 * Excel 单元格的值类型很杂：数字、富文本、公式、超链接、日期都可能出现。
 * 统一转成可读文本，否则 [object Object] 会直接进向量库。
 */
function cellToText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);

  if (typeof value === "object") {
    const cell = value as Record<string, unknown>;

    // 公式单元格：优先取缓存的计算结果，取不到再退回收到的值
    if ("result" in cell) return cellToText(cell.result);

    // 富文本：把所有文本片段拼起来
    if ("richText" in cell && Array.isArray(cell.richText)) {
      return cell.richText
        .map((run) => {
          const fragment = run as { text?: unknown };
          return typeof fragment.text === "string" ? fragment.text : "";
        })
        .join("")
        .trim();
    }

    // 超链接：显示文字比 URL 更有检索价值，优先取文字
    if ("text" in cell) return cellToText(cell.text);
    if ("hyperlink" in cell) return cellToText(cell.hyperlink);
  }

  return "";
}
