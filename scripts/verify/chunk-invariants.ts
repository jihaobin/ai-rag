/**
 * 切分不变量验证（有界穷举）。
 *
 * 它不是单元测试：单元测试只跑你想到的几个例子，这里把一小块输入空间**全部枚举**一遍。
 * 枚举的是文档形状，不是具体句子——节数、每节行数、块长、标题风格，
 * 每种组合都真跑一遍 `chunkDocuments`，然后检查三条本该永远成立的性质。
 *
 * 用法：
 *   vpx ./scripts/verify/chunk-invariants.ts
 *
 * 退出码 0 = 全部成立；1 = 有不变量被违反（输出反例）。
 *
 * 被验证的性质（对应 docs/handoff.md 里点名的"一改就坏、不测发现不了"）：
 *
 *   INV-A  每个块都带着它所在节的标题
 *          —— 一个只有"点击下一步"的块，脱离标题就没有检索价值。
 *   INV-B  一个块不混两节的内容
 *          —— 手册的"安装"章和第 3 章正文切成同一块，答案会串味。
 *   INV-C  每一节都至少产出一个块
 *          —— 整节消失等于内容没了，但摄取结果仍报成功，最隐蔽。
 *   INV-D  记录类切碎后，学号跟着每一块走
 *          —— 否则这一块不知道属于谁，检索命中也没法引用回原始行。
 *   INV-E  放得下的记录不切
 *          —— 一条记录本身就是完整事实，切了就是制造半条记录。
 *
 * 边界说明（这是"有界"的部分，别当成全量证明）：
 *   节数 ≤ 3，每节正文 ≤ 2 行，块长 ∈ {400, 60}，记录块长 ∈ {800, 80}。
 *   标题只覆盖 Markdown 的 `#` 与 reST 的下划线两种写法。
 */
import { Document } from "@langchain/classic/document";
import { chunkDocuments } from "../../src/ingest/chunk.ts";

/** 正文标记：#S{节}B{行}#。用它反查"这一块属于哪一节"，不依赖解析器的输出。 */
const MARKER = /#S(\d+)B(\d+)#/g;

interface Section {
  index: number;
  heading: string;
  lines: string[];
}

interface Violation {
  invariant: string;
  caseLabel: string;
  detail: string;
}

const violations: Violation[] = [];
let caseCount = 0;

function fail(invariant: string, caseLabel: string, detail: string): void {
  violations.push({ invariant, caseLabel, detail });
}

/** 造一节：标题用"标题N"，正文每行带唯一标记，便于反查归属。 */
function makeSections(sectionCount: number, linesPerSection: number): Section[] {
  return Array.from({ length: sectionCount }, (_, i) => {
    const index = i + 1;
    return {
      index,
      heading: `标题${index}`,
      lines: Array.from(
        { length: linesPerSection },
        (_, j) => `正文${index}-${j + 1}内容 #S${index}B${j + 1}# 填充`,
      ),
    };
  });
}

/** Markdown 用 `#` 标题；reST 用"标题文本 + 等号下划线"。 */
function buildDoc(flavor: "markdown" | "rest", sections: Section[]): string {
  return sections
    .map((section) => {
      const body = section.lines.join("\n");
      return flavor === "markdown"
        ? `# ${section.heading}\n\n${body}`
        : `${section.heading}\n======\n\n${body}`;
    })
    .join("\n\n");
}

async function checkMarkup(
  flavor: "markdown" | "rest",
  sections: Section[],
  size: number,
): Promise<void> {
  caseCount += 1;

  const extension = flavor === "markdown" ? "doc.md" : "doc.rst";
  const label = `${flavor} ${sections.length} 节 x ${sections[0]?.lines.length ?? 0} 行，块长 ${size}`;
  const text = buildDoc(flavor, sections);

  const chunks = await chunkDocuments(
    [new Document({ pageContent: text, metadata: { source: extension } })],
    "markup",
    { size, overlap: Math.min(60, Math.floor(size / 5)) },
    extension,
  );

  const seen = new Set<number>();

  for (const chunk of chunks) {
    const owners = [...new Set([...chunk.pageContent.matchAll(MARKER)].map((m) => Number(m[1])))];
    if (owners.length === 0) continue;

    for (const owner of owners) seen.add(owner);

    // INV-B：一块里出现了两节的正文标记，说明节边界没切开
    if (owners.length > 1) {
      fail("INV-B 一块不混两节", label, `同一块里混了第 ${owners.join(" 节与第 ")} 节的内容`);
    }

    // INV-A：这块属于第 owner 节，就必须带着那一节的标题
    for (const owner of owners) {
      const heading = sections.find((section) => section.index === owner)?.heading ?? "";
      if (!chunk.pageContent.includes(heading)) {
        fail("INV-A 每块都带本节标题", label, `第 ${owner} 节的块里找不到标题"${heading}"`);
      }
    }
  }

  // INV-C：每一节都得有块，整节消失是最隐蔽的失败
  for (const section of sections) {
    if (!seen.has(section.index)) {
      fail("INV-C 每节都要产出块", label, `第 ${section.index} 节整节消失`);
    }
  }
}

async function checkRecord(size: number, repeatCount: number): Promise<void> {
  caseCount += 1;

  const id = "20260001";
  const remarks = `备注: ${"很长的备注".repeat(repeatCount)}`;
  const text = `学号: ${id}\n${remarks}`;
  const label = `record 块长 ${size}，备注 ${remarks.length} 字`;

  const chunks = await chunkDocuments(
    [new Document({ pageContent: text, metadata: { source: "students.csv", row: 2 } })],
    "record",
    { size, overlap: 0 },
    "students.csv",
  );

  if (chunks.length === 0) {
    fail("INV-D 标识跟着每一块走", label, "整条记录没有产出任何块");
    return;
  }

  // INV-D：超长记录切碎后，每块都得能认回自己是谁
  for (const chunk of chunks) {
    if (!chunk.pageContent.includes(id)) {
      fail("INV-D 标识跟着每一块走", label, `有一块里没有学号 ${id}`);
    }
  }

  // INV-E：放得下的记录不该被切
  if (text.length <= size) {
    if (chunks.length !== 1) {
      fail(
        "INV-E 放得下的记录不切",
        label,
        `${text.length} 字 ≤ ${size}，却被切成 ${chunks.length} 块`,
      );
    } else if (chunks[0]?.pageContent !== text) {
      fail("INV-E 放得下的记录不切", label, "唯一一块的内容与原文不一致");
    }
  }
}

// ---- 枚举 ----

console.log("切分不变量验证（有界穷举）");
console.log("─".repeat(64));

for (const flavor of ["markdown", "rest"] as const) {
  for (const sectionCount of [1, 2, 3]) {
    for (const linesPerSection of [1, 2]) {
      for (const size of [400, 60]) {
        await checkMarkup(flavor, makeSections(sectionCount, linesPerSection), size);
      }
    }
  }
}

for (const size of [800, 80]) {
  for (const repeatCount of [2, 40, 300]) {
    await checkRecord(size, repeatCount);
  }
}

// ---- 报告 ----

const grouped = new Map<string, Violation[]>();
for (const violation of violations) {
  const list = grouped.get(violation.invariant) ?? [];
  list.push(violation);
  grouped.set(violation.invariant, list);
}

console.log(`跑了 ${caseCount} 种文档形状。`);

if (violations.length === 0) {
  console.log("全部不变量成立 OK");
  process.exit(0);
}

console.log(`\n有 ${grouped.size} 条不变量被违反：`);
for (const [invariant, list] of grouped) {
  const uniqueCases = [...new Set(list.map((item) => item.caseLabel))];
  console.log(`\nFAIL ${invariant}`);
  console.log(`  在 ${uniqueCases.length} 种写法上不成立，例如：`);
  for (const item of list.slice(0, 3)) {
    console.log(`    - ${item.caseLabel} -> ${item.detail}`);
  }
}

console.log(`
怎么读这份结果：
反例里写的是"哪一节的正文进了哪一块"，照着这个形状造一份文档就能复现。
不变量本身不要为了让它变绿而放宽——放宽之后它就不再拦得住真正的坏改动。`);
process.exit(1);
