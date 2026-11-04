/**
 * 场景三：切分结果长什么样，以及为什么不同格式切法不同。
 *
 * 这个例子不演示"怎么调用"，而是把切分结果摊开给你看。
 *
 * 学习这个模块时最容易困惑的一点是：同样是 100 个字，
 * 为什么 CSV 一行一块、PDF 按页切、Markdown 按标题切？
 * 跑一遍这个脚本就能直观看到差异，以及每种切法保住了什么信息。
 *
 * 运行：vpx ./examples/03-inspect-chunks.ts
 */
import path from "node:path";
import { ingest } from "../src/ingest/index.ts";

const SAMPLES = path.resolve(import.meta.dirname, "../data/samples");

/** 每个样例只展示前几块，否则 CSV 的 12 行会刷屏。 */
const CASES = [
  { file: "students.csv", note: "记录类：一行一块，带行号。不能切——切了名字和分数就分家了" },
  { file: "students.xlsx", note: "记录类：同 CSV，但额外带工作表名，跨表不混" },
  { file: "courses.json", note: "记录类：一个对象一块，嵌套字段压成 JSON 保留下来" },
  {
    file: "system-config.json",
    note: "记录类：深层嵌套按叶子路径展开，能回查 $.database.pool.max",
  },
  { file: "student-handbook.pdf", note: "长文类：按页切开，再按长度切。带页码" },
  { file: "api-doc.md", note: "标记类：先按标题切节，每块都重复标题，避免孤儿块" },
  { file: "annual-report.pptx", note: "单元类：一页幻灯片一块，页内要点合并而不是拆散" },
  { file: "src/grade-calc.ts", note: "代码类：沿函数边界切，一块就是完整的一个函数" },
];

async function main() {
  for (const { file, note } of CASES) {
    const result = await ingest({ kind: "path", path: path.join(SAMPLES, file) });

    console.log(`\n${"=".repeat(74)}`);
    console.log(`${file}  (${note})`);

    if (!result.ok) {
      console.log(`  失败: ${result.error.reason}`);
      continue;
    }

    console.log(`  形态=${result.value.kind}  块数=${result.value.chunks.length}`);

    const shown = result.value.chunks.slice(0, file === "students.csv" ? 2 : 3);
    for (const [index, chunk] of shown.entries()) {
      // 把 metadata 里真正有用的定位字段挑出来，其余略过。
      // 嵌套对象（比如 pdf-parse 的 loc）要展开成 "a.b"，直接 String() 会得到 [object Object]
      const locator = Object.entries(chunk.metadata)
        .filter(([key]) => !["source", "format", "kind", "columns"].includes(key))
        .flatMap(([key, value]) => describeField(key, value))
        .join(" ");

      console.log(`  [${index + 1}] ${locator || "（无定位信息）"}`);
      console.log(
        `      ${chunk.pageContent
          .split("\n")
          .filter(Boolean)
          .slice(0, 3)
          .map((line) => line.trim().slice(0, 68))
          .join("\n      ")}`,
      );
    }

    const hidden = result.value.chunks.length - shown.length;
    if (hidden > 0) console.log(`      …还有 ${hidden} 块`);
  }

  // ---------------------------------------------------------------------
  // 看完这些输出，可以总结出三条规律：
  //
  // 1. 表格类永远不切。一行就是一个完整事实，"薛若兰的数学是 66" 这件事
  //    不能拆到两个块里，否则检索命中一半，模型看到的名字和分数对不上。
  //
  // 2. 长文类先按结构切，再按长度切。结构（页、章节、幻灯片）是作者
  //    已经标好的语义边界，比按字数硬切准得多。
  //
  // 3. 每个块都必须能独立读懂。这就是为什么 Markdown 的子块要重复标题、
  //    代码块要带文件路径、表格块要带行号——
  //    块被单独检索出来时，旁边的上下文已经不见了。
  // ---------------------------------------------------------------------
}

await main();

/**
 * 把 metadata 的一个字段渲染成可读的 "key=value"。
 * 嵌套对象展开成 "loc.pageNumber=1"，标量直接拼。
 * 这一步纯粹是为了让输出好看，真实应用里 metadata 是直接透传给向量库的。
 */
function describeField(key: string, value: unknown): string[] {
  if (value === undefined || value === null || value === "") return [];

  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([innerKey, innerValue]) =>
      describeField(`${key}.${innerKey}`, innerValue),
    );
  }

  return [`${key}=${scalarToString(value).replace(/\s+/g, " ").slice(0, 24)}`];
}

/** 只处理真正的标量；到这一步 value 一定不是对象，因为对象已在上面递归展开了。 */
function scalarToString(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  if (typeof value === "symbol") return value.description ?? "";
  return "";
}
