import { Document } from "@langchain/classic/document";
import { dsvFormat } from "d3-dsv";
import type { LoaderFn, Source } from "../types.ts";
import { describeSource, readText } from "./binary.ts";

/**
 * CSV / TSV：一行一条记录，一行一块。
 *
 * 这里没有直接用 @langchain/community 的 CSVLoader，原因是它产出不了行号，
 * 而表格数据的可追溯性完全依赖"第几行"。
 * 一屏表格里可能有三十个同名同姓的学生，只靠正文没法指回原始那一行。
 *
 * 自己用 d3-dsv 解析的代价很小，换来的是每条记录都带 source + row 元数据，
 * 后面切分、入库、引用全都依赖这两个字段。
 */
export function createDelimitedLoader(separator: "," | "\t"): LoaderFn {
  return async (source: Source) => {
    const text = await readText(source);
    const rows = dsvFormat(separator).parse(text.trim());
    const columns = rows.columns;

    // 用表头做 key，正文变成"字段: 值"逐行排列。
    // 这样每个块都能被 embedding 模型按字段名理解，
    // 不会出现一串没有语义的数字。
    return (
      rows
        .map((row, index) => {
          const lines: string[] = [];
          for (const column of columns) {
            const value = row[column]?.trim();
            if (value) lines.push(`${column.trim()}: ${value}`);
          }

          return new Document({
            pageContent: lines.join("\n"),
            metadata: {
              source: describeSource(source),
              format: separator === "\t" ? "tsv" : "csv",
              // 加 2：1 行表头 + d3-dsv 的 0 基索引
              row: index + 2,
              columns: columns.join(","),
            },
          });
        })
        // 全空行（比如文件末尾的空行）不产生空块
        .filter((doc) => doc.pageContent.length > 0)
    );
  };
}
