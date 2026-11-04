/**
 * BM25 检索：评测的基线检索器，也是生产里混合检索的稀疏一路。
 *
 * 为什么要有它：
 * 1. 评测必须能离线、可重复、零成本地跑。纯向量方案依赖 embedding 接口，
 *    接口一抖、模型一换，历史数字就没法对比了。
 * 2. 纯向量检索对精确匹配很差。用户问"20260001 的数学成绩"时，
 *    关键词匹配往往比语义匹配更准。生产里一般是 BM25 + 向量双路召回再融合。
 * 3. 有了这个基线，之后接向量检索时可以回答一个关键问题：
 *    "向量到底比关键词好多少？"——没有基线就没法回答。
 *
 * 中文分词的现实做法：不引入词典，直接切 bigram。
 * "数学成绩" → 数学/学成/成绩。这对中文检索足够好用，
 * 而且没有词典就永远不会出现"未登录词"问题。
 */

/** 停用词。中文里这些词几乎不携带检索信息，留着只会污染打分。 */
const STOPWORDS = new Set([
  "的",
  "了",
  "是",
  "在",
  "和",
  "有",
  "就",
  "不",
  "人",
  "都",
  "一",
  "一个",
  "上",
  "也",
  "很",
  "到",
  "说",
  "要",
  "去",
  "会",
  "着",
  "没有",
  "看",
  "好",
  "自己",
  "这",
  "那",
  "什么",
  "怎么",
  "为什么",
  "如何",
  "哪些",
  "多少",
  "the",
  "a",
  "an",
  "is",
  "are",
  "was",
  "were",
  "of",
  "to",
  "and",
  "or",
  "in",
  "on",
  "for",
]);

/**
 * 切词：中文按 bigram，英文数字按单词。
 *
 * 混排文本（"数学 66 分"）要同时处理，否则英文部分会退化成单字符，
 * 检索 "C101" 这种课程号就完全失效。
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  const lower = text.toLowerCase();

  // 先把文本切成「连续中文」和「连续非中文」的片段
  const segments = lower.match(/[\u4e00-\u9fa5]+|[a-z0-9]+/g) ?? [];

  for (const segment of segments) {
    if (/^[\u4e00-\u9fa5]+$/.test(segment)) {
      // 中文：单字 + bigram。单字保证短 query 也能命中，bigram 保证短语精度
      for (const char of segment) {
        if (!STOPWORDS.has(char)) tokens.push(char);
      }
      for (let i = 0; i + 1 < segment.length; i += 1) {
        const gram = segment.slice(i, i + 2);
        if (!STOPWORDS.has(gram)) tokens.push(gram);
      }
    } else {
      // 英文/数字：整词保留，不做 stemming（课程号、错误码这类必须精确）
      if (!STOPWORDS.has(segment)) tokens.push(segment);
    }
  }

  return tokens;
}

interface IndexedDoc {
  tokens: string[];
  length: number;
  pageContent: string;
  metadata: Record<string, unknown>;
}

export interface Bm25Index {
  docs: IndexedDoc[];
  /** 词 → 出现在多少个文档里 */
  documentFrequency: Map<string, number>;
  /** 平均文档长度，BM25 的长度归一化要用 */
  averageLength: number;
}

/** BM25 的两个标准参数。k1 控制词频饱和，b 控制长度归一化强度。 */
const K1 = 1.5;
const B = 0.75;

export function buildBm25Index(
  chunks: Array<{ pageContent: string; metadata: Record<string, unknown> }>,
): Bm25Index {
  const docs: IndexedDoc[] = chunks.map((chunk) => {
    const tokens = tokenize(chunk.pageContent);
    return {
      tokens,
      length: tokens.length,
      pageContent: chunk.pageContent,
      metadata: chunk.metadata,
    };
  });

  const documentFrequency = new Map<string, number>();
  for (const doc of docs) {
    // 同一个词在一个文档里出现多次只算一次文档频率
    for (const token of new Set(doc.tokens)) {
      documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
    }
  }

  const totalLength = docs.reduce((sum, doc) => sum + doc.length, 0);

  return {
    docs,
    documentFrequency,
    averageLength: docs.length === 0 ? 0 : totalLength / docs.length,
  };
}

/**
 * 打分。返回按相关度降序的文档。
 *
 * BM25 公式：
 *   score = Σ IDF(q) * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * |d| / avgdl))
 *
 * 直觉上两点值得记住：
 * - IDF 让"的""是"这类到处出现的词几乎不贡献分数，稀有词贡献很大。
 * - 分母里的长度归一化让长文档不会因为词多就占便宜。
 */
export function searchBm25(
  index: Bm25Index,
  query: string,
  k: number,
): Array<IndexedDoc & { score: number }> {
  const queryTokens = tokenize(query);
  const total = index.docs.length;
  if (total === 0 || queryTokens.length === 0) return [];

  const querySet = [...new Set(queryTokens)];

  const scored = index.docs.map((doc) => {
    const termFrequencies = new Map<string, number>();
    for (const token of doc.tokens) {
      termFrequencies.set(token, (termFrequencies.get(token) ?? 0) + 1);
    }

    let score = 0;
    for (const token of querySet) {
      const tf = termFrequencies.get(token) ?? 0;
      if (tf === 0) continue;

      const df = index.documentFrequency.get(token) ?? 0;
      // 加 0.5 的平滑，避免出现负 IDF
      const idf = Math.log(1 + (total - df + 0.5) / (df + 0.5));

      const lengthRatio = index.averageLength === 0 ? 1 : doc.length / index.averageLength;
      const denominator = tf + K1 * (1 - B + B * lengthRatio);

      score += idf * ((tf * (K1 + 1)) / denominator);
    }

    return { ...doc, score };
  });

  return scored
    .filter((doc) => doc.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
