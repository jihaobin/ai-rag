import type { EvalCase, GoldEvidence, Retrieved } from "./types.ts";

/**
 * 检索层指标。
 *
 * 这里只算三个指标：hit@k、MRR、以及按题型的分层统计。
 * 刻意不算 precision / recall@全部——
 * 因为没标注负例，把所有未标注的块都当成"不相关"，precision 会虚低，
 * 但真相往往是你没标而不是它不相关。这个数字会引导你去做错误优化。
 *
 * 想算 precision 的前提是：每道题都标出"哪些块是完全无关的干扰项"，
 * 而这在大多数团队里都没有人力维护。
 */
export interface RetrievalMetrics {
  /** 用例总数（不含无答案题） */
  total: number;
  /** 正确答案没出现在 top-k 的比例。命中率是 1 - missRate */
  missRate: number;
  hitAt1: number;
  hitAt3: number;
  hitAt5: number;
  hitAt10: number;
  /** 第一个正确答案排名倒数的平均 */
  mrr: number;
  /** 按题型分层 */
  byType: Record<string, { total: number; hitAt5: number; mrr: number }>;
  /** 无答案题里，检索仍然返回了结果的比例。高说明检索器不会"查不到就说查不到" */
  unanswerableRetrievedRate: number;
  /** 逐条明细，看错例时用 */
  perCase: Array<{
    id: string;
    type: string;
    question: string;
    hitRanks: number[];
    topSources: string[];
  }>;
}

/**
 * 判断一条检索结果是否覆盖了某条证据位置。
 *
 * 所有填了的字段都要对上（AND 关系），没填的字段不参与判断。
 * 这样 "source + row" 能精确到某一行，
 * 而只写 "source + heading" 时能覆盖到整节的所有块。
 */
export function matchesEvidence(retrieved: Retrieved, evidence: GoldEvidence): boolean {
  const metadata = retrieved.metadata;

  const source = asText(metadata.source);
  // 用子串而不是全等：不同平台传进来的可能是绝对路径或相对路径
  if (!source.includes(evidence.source)) return false;

  if (evidence.page !== undefined && metadata.page !== evidence.page) return false;
  if (evidence.slide !== undefined && metadata.slide !== evidence.slide) return false;
  if (evidence.row !== undefined && metadata.row !== evidence.row) return false;
  if (evidence.sheet !== undefined && metadata.sheet !== evidence.sheet) return false;

  if (evidence.path !== undefined) {
    const path = asText(metadata.path);
    // 前缀匹配："$.database.pool.max" 能命中 "$.database.pool"
    if (
      !(
        path === evidence.path ||
        path.startsWith(`${evidence.path}.`) ||
        path.startsWith(evidence.path)
      )
    ) {
      return false;
    }
  }

  if (evidence.heading !== undefined) {
    const heading = asText(metadata.heading);
    const body = retrieved.pageContent;
    if (!heading.includes(evidence.heading) && !body.includes(evidence.heading)) return false;
  }

  // 最后一层内容核对：位置对上了，正文里还得真的有这句话
  if (evidence.mustContain !== undefined && !retrieved.pageContent.includes(evidence.mustContain))
    return false;

  return true;
}

/** 每条 gold 在 top-k 里第一次出现的排名（1 基），没出现记 0。 */
export function hitRanks(retrieved: Retrieved[], gold: GoldEvidence[], k: number): number[] {
  const top = retrieved.slice(0, k);
  return gold.map((evidence) => {
    const index = top.findIndex((item) => matchesEvidence(item, evidence));
    return index === -1 ? 0 : index + 1;
  });
}

export function evaluateRetrieval(
  cases: EvalCase[],
  retrievedByCase: Map<string, Retrieved[]>,
  k = 10,
): RetrievalMetrics {
  const answerable = cases.filter((item) => item.gold.length > 0);
  const unanswerable = cases.filter((item) => item.gold.length === 0);

  const perCase: RetrievalMetrics["perCase"] = [];
  let sumMrr = 0;
  let hit1 = 0;
  let hit3 = 0;
  let hit5 = 0;
  let hit10 = 0;
  let missed = 0;

  const byType = new Map<string, { total: number; hits: number; mrr: number }>();

  for (const item of answerable) {
    const retrieved = retrievedByCase.get(item.id) ?? [];
    const ranks = hitRanks(retrieved, item.gold, k);

    // 只要有一条证据被命中就算命中——多跳题需要两条，这里单独看
    const bestRank = Math.min(...ranks.filter((rank) => rank > 0));
    const first = Number.isFinite(bestRank) ? bestRank : 0;

    if (first === 1) hit1 += 1;
    if (first > 0 && first <= 3) hit3 += 1;
    if (first > 0 && first <= 5) hit5 += 1;
    if (first > 0 && first <= 10) hit10 += 1;
    if (first === 0) missed += 1;

    const reciprocal = first > 0 ? 1 / first : 0;
    sumMrr += reciprocal;

    const bucket = byType.get(item.type) ?? { total: 0, hits: 0, mrr: 0 };
    bucket.total += 1;
    if (first > 0 && first <= 5) bucket.hits += 1;
    bucket.mrr += reciprocal;
    byType.set(item.type, bucket);

    perCase.push({
      id: item.id,
      type: item.type,
      question: item.question,
      hitRanks: ranks,
      topSources: retrieved.slice(0, 3).map((r) => shortSource(r.metadata.source)),
    });
  }

  const total = answerable.length || 1;

  return {
    total: answerable.length,
    missRate: missed / total,
    hitAt1: hit1 / total,
    hitAt3: hit3 / total,
    hitAt5: hit5 / total,
    hitAt10: hit10 / total,
    mrr: sumMrr / total,
    byType: Object.fromEntries(
      [...byType].map(([type, bucket]) => [
        type,
        { total: bucket.total, hitAt5: bucket.hits / bucket.total, mrr: bucket.mrr / bucket.total },
      ]),
    ),
    unanswerableRetrievedRate:
      unanswerable.length === 0
        ? 0
        : unanswerable.filter((item) => (retrievedByCase.get(item.id) ?? []).length > 0).length /
          unanswerable.length,
    perCase,
  };
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function shortSource(value: unknown): string {
  const text = asText(value);
  return text.split(/[/\\]/).pop() ?? text;
}
