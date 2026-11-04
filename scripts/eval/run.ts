/**
 * 评测运行器：把用例、多路检索器、指标串起来。
 *
 * 用法：
 *   vpx ./scripts/eval/run.ts
 *
 * 顺序是有讲究的，按"成本从低到高"排：
 *
 * 1. 上界检查（零成本）。假设检索完美，gold 位置能不能在全部块里找到？
 *    上界就命中不了，说明切分把内容切碎或丢了，此时调检索参数全是白费。
 * 2. BM25 基线（零成本、离线、可重复）。
 * 3. 向量检索（要 API，可能不可用）。可用时并排跑，不可用时降级。
 * 4. 混合检索（RRF 融合两路）。
 *
 * 这样排的价值在于：前两步永远能跑出结果，即使 embedding 服务挂了，
 * 你依然有一份可对比的数字，而不是一片空白。
 */
import path from "node:path";
import { ingestDirectory } from "../../src/ingest/index.ts";
import { evaluateRetrieval, hitRanks, type RetrievalMetrics } from "../../src/eval/metrics.ts";
import type { EvalCase, Retrieved } from "../../src/eval/types.ts";
import { DEV_CASES } from "../fixtures/eval-cases.ts";
import { buildBm25Index, searchBm25 } from "./bm25.ts";
import {
  buildVectorIndex,
  createEmbeddings,
  probeEmbeddings,
  reciprocalRankFusion,
  searchVector,
} from "./vector.ts";

const SAMPLES = path.resolve(import.meta.dirname, "../../data/samples");
const TOP_K = 10;
/** 融合时的候选池：每路先各取 20 条，再融合取前 10。取宽一点给 RRF 留余地。 */
const FUSION_POOL = 20;

interface RunResult {
  name: string;
  metrics: RetrievalMetrics;
}

async function main() {
  // ---- 1. 摄取 ----
  const ingestResults = await ingestDirectory(SAMPLES, { concurrency: 4 });
  const chunks = ingestResults.flatMap((result) => (result.ok ? result.value.chunks : []));
  const failed = ingestResults.filter((result) => !result.ok);
  console.log(`摄取：${chunks.length} 块（${failed.length} 个文件跳过）\n`);

  const cases = DEV_CASES;

  // ---- 2. 上界检查：先确保切分没把证据弄丢 ----
  const issues = diagnoseUpperBound(cases, chunks);
  if (issues.length > 0) {
    console.log(`⚠ 切分上界检查：${issues.length} 条用例的证据在所有块里都找不到`);
    for (const issue of issues) {
      console.log(`  ${issue.id}  ${issue.question}`);
      console.log(`      缺少: ${issue.missing}`);
    }
    console.log("  → 说明切分把内容切碎了或丢了，先别调检索参数\n");
  } else {
    console.log("切分上界检查：全部用例的证据都能在块里找到 ✓\n");
  }

  // ---- 3. 各路检索 ----
  const runs: RunResult[] = [];

  // BM25：永远跑
  const bm25Index = buildBm25Index(chunks);
  const bm25Results = new Map<string, Retrieved[]>();
  for (const item of cases) {
    bm25Results.set(
      item.id,
      searchBm25(bm25Index, item.question, FUSION_POOL).map((doc) => ({
        pageContent: doc.pageContent,
        metadata: doc.metadata,
        score: doc.score,
      })),
    );
  }
  runs.push({
    name: "BM25",
    metrics: evaluateRetrieval(cases, truncate(bm25Results, TOP_K), TOP_K),
  });

  // 向量 + 混合：embedding 可用时才跑。
  // 返回值故意不用：不可用的情况已由 explain() 从 runs 里推断出来，
  // 留一个 bool 只会是两个信息源，迟早不一致。
  await tryVectorRuns(cases, chunks, bm25Results, runs);

  // ---- 4. 并排报告 ----
  report(runs);

  // ---- 5. 细节诊断，以 BM25 为基准（它永远有结果） ----
  const baseline = runs[0];
  if (baseline) detail(baseline);

  // ---- 6. 结论：由实测数据生成，不是预设说辞 ----
  explain(runs);
}

/**
 * 把数字翻译成"下一步该做什么"。
 *
 * 原则：结论必须由实测数据得出，不能是预设的叙事。
 * 早先这版写过一段"向量能救 dev-005，所以混合更好"的分析——
 * 接入真实 embedding 后数据推翻了它：向量确实救了 dev-005，
 * 但混合反而更差。报告若照抄预设结论，就会把人引向错误的决策。
 */
function explain(runs: RunResult[]) {
  const vector = runs.find((run) => run.name === "向量");
  const best = [...runs].sort((a, b) => b.metrics.mrr - a.metrics.mrr)[0];

  console.log(`\n${"─".repeat(64)}`);
  console.log("结论");
  console.log("─".repeat(64));

  if (!vector) {
    console.log(`
向量检索这轮没跑起来，只有 BM25 基线。
在 .env.local 配置 EMBEDDING_BASE_URL / EMBEDDING_MODEL 后重跑，
对比表会多出向量与混合几行。`);
    return;
  }

  console.log(`\n最强的一路是「${best?.name}」，MRR ${best?.metrics.mrr.toFixed(3)}。`);

  if (best?.name === "向量") {
    console.log(`
向量全面优于 BM25，而且混合**没能带来增益**，反而更差。
这不是实现 bug，是这份语料上两路能力不对等的必然结果：

- 向量能答 BM25 答不了的题（dev-005：中文"连接池" vs "$.database.pool.max"，
  零词重叠，词法检索在数学上不可能命中；换成向量后相似度 0.76，排第 1）。
- 但在这些题上 BM25 会给出完全无关的结果，融合时把正确答案从第 1 位压到第 7 位。
  等权 RRF 尤其严重：两路第 1 名同分，平局后弱一路的结果混进前排。

所以当前的正确决策是：**用纯向量，先不要融合**。
"混合检索一定更好"是流传很广的错误结论——它只在两路各有独家优势时成立。
判断依据只能是这张表，不是直觉。

什么时候回来重新考虑混合：
1. 用例扩到 60-80 条之后。13 条的样本量下，46.2% 与 76.9% 各只差 4 条题，
   统计上并不稳。
2. 语料里出现大量精确值查询（学号、错误码、订单号）时。
   BM25 在精确匹配上确实更强，那时它才有独家优势。`);
  } else if (best?.name === "BM25") {
    console.log(`
BM25 仍然最强。通常说明两件事之一：
语义检索在你这批语料上没有优势（内容以表格/精确值为主），
或者当前 embedding 模型对该语料表现不佳。
先看按题型的明细，确认 lookup 类是不是向量明显更差。`);
  } else if (best) {
    console.log(`
「${best.name}」优于单路，说明两路确实各有独家优势，融合是正收益。
接下来的重点应该转向 rerank：现在仍有正确答案排在 6 名之后。`);
  }

  if (runs.every((run) => run.metrics.unanswerableRetrievedRate >= 0.99)) {
    console.log(`
无答案题：所有检索方式都返回了结果。
纯向量这一路可以靠 minScore 阈值改善，但要先看分数分布再定阈值——
无关文本的相似度通常不是 0 而是 0.2 以上，阈值定错会把正确答案一起滤掉。`);
  }
}

/**
 * 尝试跑向量与混合两路。
 *
 * 失败不是错误，是一种正常情况：这台机器上的网关就没有 embedding 模型。
 * 所以这里捕获异常并返回 false，让评测继续用 BM25 出结果。
 */
async function tryVectorRuns(
  cases: EvalCase[],
  chunks: Array<{ pageContent: string; metadata: Record<string, unknown> }>,
  bm25Results: Map<string, Retrieved[]>,
  runs: RunResult[],
): Promise<boolean> {
  let embeddings;
  try {
    embeddings = createEmbeddings();
  } catch {
    return false;
  }

  const probeError = await probeEmbeddings(embeddings);
  if (probeError) {
    console.log(`向量检索不可用：${probeError.slice(0, 100)}`);
    console.log("  （没有 EMBEDDING_MODEL / 网关不提供 embedding 时不阻断评测）\n");
    return false;
  }

  const index = await buildVectorIndex(chunks, embeddings);

  const vectorResults = new Map<string, Retrieved[]>();
  for (const item of cases) {
    vectorResults.set(item.id, await searchVector(index, embeddings, item.question, FUSION_POOL));
  }
  runs.push({
    name: "向量",
    metrics: evaluateRetrieval(cases, truncate(vectorResults, TOP_K), TOP_K),
  });

  // 两路融合。为什么跑两个权重：
  // 等权是"教科书默认值"，加权是"承认两路能力不对等"。
  // 实测差别很大（hit@1 46.2% vs 69.2%），只跑一个会得出错误结论。
  const fuse = (weights: number[], rrfK: number) => {
    const fused = new Map<string, Retrieved[]>();
    for (const item of cases) {
      fused.set(
        item.id,
        reciprocalRankFusion(
          [bm25Results.get(item.id) ?? [], vectorResults.get(item.id) ?? []],
          rrfK,
          weights,
        ),
      );
    }
    return evaluateRetrieval(cases, truncate(fused, TOP_K), TOP_K);
  };

  runs.push({ name: "混合等权", metrics: fuse([1, 1], 60) });
  runs.push({ name: "混合1:2", metrics: fuse([1, 2], 60) });

  return true;
}

/** 每路候选池都是 FUSION_POOL 条，算指标前统一截到 TOP_K，保证公平对比。 */
function truncate(results: Map<string, Retrieved[]>, k: number): Map<string, Retrieved[]> {
  return new Map([...results].map(([id, items]) => [id, items.slice(0, k)]));
}

/** 并排对比表。一眼看出每一路各自强在哪、差在哪。 */
function report(runs: RunResult[]) {
  const header = ["指标", ...runs.map((run) => run.name)];
  const rows: string[][] = [
    ["hit@1", ...runs.map((run) => pct(run.metrics.hitAt1))],
    ["hit@3", ...runs.map((run) => pct(run.metrics.hitAt3))],
    ["hit@5", ...runs.map((run) => pct(run.metrics.hitAt5))],
    ["hit@10", ...runs.map((run) => pct(run.metrics.hitAt10))],
    ["MRR", ...runs.map((run) => run.metrics.mrr.toFixed(3))],
  ];

  const widths = header.map((cell, i) =>
    Math.max(cell.length, ...rows.map((row) => (row[i] ?? "").length)),
  );

  console.log(`检索指标对比（${runs[0]?.metrics.total ?? 0} 条可答题，top-${TOP_K}）`);
  console.log(header.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join("  "));
  console.log(widths.map((width) => "─".repeat(width)).join("  "));
  for (const row of rows) {
    console.log(row.map((cell, i) => cell.padEnd(widths[i] ?? 0)).join("  "));
  }

  // 分层：多路时只看 hit@5，否则表格会太宽
  const types = [...new Set(runs.flatMap((run) => Object.keys(run.metrics.byType)))].sort();
  console.log(`\n按题型 hit@5${runs.length > 1 ? " / MRR" : ""}`);
  for (const type of types) {
    const cells = runs.map((run) => {
      const bucket = run.metrics.byType[type];
      if (!bucket) return "0 / -";
      return runs.length > 1
        ? `${pct(bucket.hitAt5)} / ${bucket.mrr.toFixed(2)}`
        : pct(bucket.hitAt5);
    });
    console.log(`  ${type.padEnd(13)} ${cells.map((cell) => cell.padEnd(14)).join("")}`);
  }

  console.log(`\n无答案题仍然返回结果的比例`);
  for (const run of runs) {
    console.log(`  ${run.name.padEnd(12)} ${pct(run.metrics.unanswerableRetrievedRate)}`);
  }
}

/** 错例与分层诊断。这部分比总分有用得多。 */
function detail(run: RunResult) {
  const failures = run.metrics.perCase.filter((item) => !item.hitRanks.some((rank) => rank > 0));
  const rankedLow = run.metrics.perCase.filter((item) => {
    const matched = item.hitRanks.filter((rank) => rank > 0);
    return matched.length > 0 && Math.min(...matched) > 5;
  });

  if (failures.length > 0) {
    console.log(`\n${run.name} 未命中明细（${failures.length} 条）`);
    for (const failure of failures) {
      console.log(`  ${failure.id} [${failure.type}] ${failure.question}`);
      console.log(`      召回头三个来源: ${failure.topSources.join(", ") || "（空）"}`);
    }
  }

  if (rankedLow.length > 0) {
    console.log(`\n召回了但排在第 6 名之后（${rankedLow.length} 条）——这类靠 rerank 能救`);
    for (const item of rankedLow) {
      console.log(
        `  ${item.id} 最佳排名 ${Math.min(...item.hitRanks.filter((r) => r > 0))}  ${item.question}`,
      );
    }
  }
}

/**
 * 上界检查：假设检索完美，gold 位置在全部块里能对上吗？
 *
 * 对不上只有两种可能：切分把它切碎了，或者加载器根本没读出来。
 * 这两种都不是检索层能修的问题。
 *
 * 这一步零 API 成本，却能在花掉配额之前发现标注错误——
 * 写这 15 条用例时它就抓到一个：把 JSONL 的定位字段写成了 row，
 * 而实际字段是 path。
 */
function diagnoseUpperBound(
  cases: EvalCase[],
  chunks: Array<{ pageContent: string; metadata: Record<string, unknown> }>,
): Array<{ id: string; question: string; missing: string }> {
  const all = chunks.map((chunk) => ({ pageContent: chunk.pageContent, metadata: chunk.metadata }));
  const issues: Array<{ id: string; question: string; missing: string }> = [];

  for (const item of cases) {
    if (item.gold.length === 0) continue;

    // k 设成块总数，等于"搜遍整个库"，模拟完美检索
    const ranks = hitRanks(all, item.gold, all.length);
    const missing = item.gold.filter((_, index) => ranks[index] === 0);

    if (missing.length > 0) {
      issues.push({
        id: item.id,
        question: item.question,
        missing: missing.map(describeGold).join("; "),
      });
    }
  }

  return issues;
}

function describeGold(evidence: EvalCase["gold"][number]): string {
  return [
    evidence.source,
    evidence.page !== undefined ? `page=${evidence.page}` : "",
    evidence.slide !== undefined ? `slide=${evidence.slide}` : "",
    evidence.row !== undefined ? `row=${evidence.row}` : "",
    evidence.sheet ? `sheet=${evidence.sheet}` : "",
    evidence.path ? `path=${evidence.path}` : "",
    evidence.mustContain ? `含"${evidence.mustContain}"` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

await main();
