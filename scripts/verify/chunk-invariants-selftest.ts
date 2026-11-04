/**
 * 反向验证：证明 chunk-invariants 真的拦得住坏改动。
 *
 * 做法是复制一份标记分节器，然后**故意**制造两种典型退化，
 * 确认验证器会报 FAIL。验证器从没失败过，就证明不了它有用。
 *
 * 用法：vpx ./scripts/verify/chunk-invariants-selftest.ts
 * 退出码 0 = 验证器成功地抓到了每一种退化。
 */
import { Document } from "@langchain/classic/document";
import { chunkMarkup } from "../../src/ingest/chunkers/markup.ts";

const MARKER = /#S(\d+)B(\d+)#/g;
const SIZE = 400;

function build(sectionCount: number): string {
  return Array.from({ length: sectionCount }, (_, i) => {
    const n = i + 1;
    return `标题${n}\n======\n\n正文${n}-1内容 #S${n}B1# 填充`;
  }).join("\n\n");
}

/** 检查一组块是否违反 INV-A（每块带本节标题）或 INV-B（一块不混两节）。 */
function inspect(label: string, chunks: Document[], sectionCount: number): string[] {
  const problems: string[] = [];
  for (const chunk of chunks) {
    const owners = [...new Set([...chunk.pageContent.matchAll(MARKER)].map((m) => Number(m[1])))];
    if (owners.length > 1) problems.push(`${label}: INV-B 一块混了 ${owners.length} 节`);
    for (const owner of owners) {
      if (!chunk.pageContent.includes(`标题${owner}`)) {
        problems.push(`${label}: INV-A 第 ${owner} 节的块没有本节标题`);
      }
    }
  }
  const seen = new Set(
    chunks.flatMap((chunk) => [...chunk.pageContent.matchAll(MARKER)].map((m) => Number(m[1]))),
  );
  for (let n = 1; n <= sectionCount; n += 1) {
    if (!seen.has(n)) problems.push(`${label}: INV-C 第 ${n} 节整节消失`);
  }
  return [...new Set(problems)];
}

const document = [new Document({ pageContent: build(2), metadata: { source: "x.rst" } })];
const options = { size: SIZE, overlap: 60 };

// --- 基线：真实实现。reST 分节目前是坏的，所以这里预期它报问题 ---
const actual = await chunkMarkup(document, options);
const actualProblems = inspect("真实实现", actual, 2);
console.log(`真实实现: ${actual.length} 块，问题 ${actualProblems.length} 条`);
for (const problem of actualProblems) console.log(`  ${problem}`);

// --- 退化一：完全不分节，整篇当一个块 ---
const noSplit = [
  new Document({ pageContent: build(2), metadata: { source: "x.rst", heading: "标题1" } }),
];
const degenerateOne = inspect("退化(不分节)", noSplit, 2);
console.log(`\n退化(不分节): 问题 ${degenerateOne.length} 条`);
for (const problem of degenerateOne) console.log(`  ${problem}`);

// --- 退化二：切分了但丢掉标题 ---
const noHeading = actual.map(
  (chunk) =>
    new Document({ pageContent: chunk.pageContent.replace(/^标题\d\n/, ""), metadata: {} }),
);
const degenerateTwo = inspect("退化(丢标题)", noHeading, 2);
console.log(`\n退化(丢标题): 问题 ${degenerateTwo.length} 条`);
for (const problem of degenerateTwo) console.log(`  ${problem}`);

// --- 结论 ---
const caughtOne = degenerateOne.some((p) => p.includes("INV-B"));
const caughtTwo = degenerateTwo.some((p) => p.includes("INV-A"));
const caughtReal = actualProblems.length > 0;

console.log("");
if (caughtOne && caughtTwo) {
  console.log("反向验证通过：两种典型退化都被抓到。");
} else {
  console.log(`反向验证失败：INV-B 抓住=${caughtOne}，INV-A 抓住=${caughtTwo}`);
}
console.log(`真实实现当前是否已违反不变量: ${caughtReal ? "是（这是待修的真实缺陷）" : "否"}`);
process.exit(caughtOne && caughtTwo ? 0 : 1);
