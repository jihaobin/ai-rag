/**
 * 向量检索：语义召回这一路。
 *
 * 为什么保留这个实现而不是只用 BM25：
 * BM25 是词法匹配，遇到"中文问句 vs 英文 key"这种零词重叠就完全失效
 * （见评测里 dev-005 的失败）。向量检索处理这类问题的能力是它存在的唯一理由。
 *
 * 但它也有明确的短板：对精确值（学号、错误码、课程号）反而不如关键词。
 * 所以生产里两者是互补的，不是替代关系——混合检索才是终态。
 *
 * 设计上的一个关键点：客户端是**延迟创建**的。
 * 这个文件可以在没有 embedding 服务时被 import 而不报错，
 * 让评测脚本能自己决定"这次跑不跑向量这一路"。
 * 早先版本在模块顶层就建客户端，导致缺少 API Key 时整个评测直接崩掉，
 * 连 BM25 那部分结果都拿不到。
 */
import { OpenAIEmbeddings } from "@langchain/openai";
import type { Retrieved } from "../../src/eval/types.ts";

/**
 * 向量化能力的最小接口。
 *
 * 刻意不依赖 OpenAIEmbeddings 这个具体类：
 * 依赖具体类会让测试无法进行——真实模型要么要钱要么要服务，
 * 而 cosine、索引构建、RRF 融合这些逻辑跟模型无关，完全可以用假向量验证。
 * OpenAIEmbeddings 在结构上满足这个接口，所以不用改任何调用方。
 */
export interface Embedder {
  embedQuery(text: string): Promise<number[]>;
  embedDocuments(texts: string[]): Promise<number[][]>;
}

/** 向量索引：块和向量平行存放，下标一一对应。 */
export interface VectorIndex {
  vectors: number[][];
  chunks: Array<{ pageContent: string; metadata: Record<string, unknown> }>;
}

/**
 * 按环境变量创建 embedding 客户端。
 *
 * 一个容易踩的坑：对话网关和 embedding 服务通常是**两套独立的东西**。
 * 这台机器上对话走 magpie（3425，76 个模型但没有一个 embedding），
 * 而向量走 LM Studio（1234，本地跑 qwen3-embedding-4b）。
 * 所以 embedding 用自己的一组变量，不能蹭 BASE_URL——
 * 蹭了就会把 embedding 请求发到对话网关上，报 404 model not found。
 *
 * 用 OpenAI 兼容协议而不是绑死某个厂商：EMBEDDING_BASE_URL 指向哪里就用哪里，
 * LM Studio、Ollama、vLLM、OpenAI 官方都暴露 /v1/embeddings，代码不用改。
 */
export function createEmbeddings(): OpenAIEmbeddings {
  const apiKey = process.env.EMBEDDING_API_KEY ?? process.env.API_KEY;
  const baseURL = process.env.EMBEDDING_BASE_URL;

  if (!apiKey) {
    throw new Error("缺少 EMBEDDING_API_KEY（或 API_KEY），无法创建 embedding 客户端");
  }

  return new OpenAIEmbeddings({
    // 中文语料要用支持中文的模型。当前用 qwen3-embedding-4b（2560 维，中文很强）。
    model: process.env.EMBEDDING_MODEL ?? "text-embedding-3-small",
    apiKey,
    configuration: baseURL ? { baseURL } : undefined,
  });
}

/**
 * 探测 embedding 服务是否可用。
 *
 * 不靠"有没有配 API_KEY"来判断——配了 key 但网关不提供 embedding 模型的情况
 * 完全可能（这台机器上的 magpie 网关就是这样，76 个模型里没有一个 embedding）。
 * 真发一次请求才知道行不行。
 */
export async function probeEmbeddings(embeddings: Embedder): Promise<string | undefined> {
  try {
    await embeddings.embedQuery("探活");
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message.split("\n")[0] : String(error);
  }
}

/**
 * 向量缓存在进程内共享。
 *
 * 评测会反复跑同一批块，不缓存的话每次重跑都要重算 90 个向量。
 * 接真实向量库后这层缓存就没必要了——数据库自己会存。
 */
const cache = new Map<string, number[]>();

export async function buildVectorIndex(
  chunks: Array<{ pageContent: string; metadata: Record<string, unknown> }>,
  embeddings: Embedder,
): Promise<VectorIndex> {
  // 去重后再请求：重复的正文（比如多个块共享的标题行）只算一次
  const unique = [...new Set(chunks.map((chunk) => chunk.pageContent))];
  const missing = unique.filter((text) => !cache.has(text));

  if (missing.length > 0) {
    const vectors = await embeddings.embedDocuments(missing);
    missing.forEach((text, index) => {
      const vector = vectors[index];
      if (vector) cache.set(text, vector);
    });
  }

  return {
    chunks: chunks.map((chunk) => ({ pageContent: chunk.pageContent, metadata: chunk.metadata })),
    vectors: chunks.map((chunk) => cache.get(chunk.pageContent) ?? []),
  };
}

/**
 * 余弦相似度。
 *
 * 显式算而不是直接点积：很多模型输出的向量已归一化，点积等价，
 * 但这是模型行为而不是接口约定。换个模型没归一化，点积就错了，
 * 而且错得很隐蔽——排序会变形但不报错。
 */
function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }

  return normA === 0 || normB === 0 ? 0 : dot / Math.sqrt(normA * normB);
}

export interface VectorSearchOptions {
  /**
   * 相似度下限。低于它的结果会被丢弃。
   *
   * 这是无答案题能不能被正确识别的前提：
   * 没有阈值时，暴力检索永远会返回 k 条，哪怕全是无关内容。
   * 建议先用评测集扫一遍 0.2 ~ 0.5，看"无关问题"的分数分布落在哪。
   */
  minScore?: number;
}

export async function searchVector(
  index: VectorIndex,
  embeddings: Embedder,
  query: string,
  k: number,
  options: VectorSearchOptions = {},
): Promise<Retrieved[]> {
  const queryVector = await embeddings.embedQuery(query);
  const threshold = options.minScore ?? 0;

  return index.chunks
    .map((chunk, i) => ({
      pageContent: chunk.pageContent,
      metadata: chunk.metadata,
      score: cosine(queryVector, index.vectors[i] ?? []),
    }))
    .filter((item) => (item.score ?? 0) >= threshold)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, k);
}

/**
 * 倒数排名融合（RRF）：合并多路召回结果。
 *
 * 为什么用 RRF 而不是"分数加权求和"：
 * BM25 的分数是无界的（可以是 14.7，也可以是 120），
 * 余弦相似度固定在 -1 到 1。两者量纲不同，直接相加等于让 BM25 单方面决定排序。
 * 归一化能救一部分，但归一化依赖当次结果集的分布，换个查询就漂了。
 *
 * RRF 只用排名不用分数：score = Σ weight / (k + rank)，
 * 天然免疫量纲差异。权重默认 1:1，但两路能力悬殊时必须调——
 * 见下面的实测说明。
 *
 * 参数 k 常见取 60（原论文经验值），作用是压低头部排名的垄断程度。
 *
 * ⚠ 一个必须知道的实测结论（本仓库 13 条用例、90 块的语料上测的）：
 * 等权 RRF 的表现**不如纯向量检索**：
 *
 *   纯向量   hit@1 76.9%  hit@5 84.6%  MRR 0.795
 *   等权混合 hit@1 46.2%  hit@5 69.2%  MRR 0.608
 *   1:2 加权 hit@1 69.2%  hit@5 76.9%  MRR 0.723
 *
 * 原因不是实现错，而是两路能力不对等：
 * 向量能解决 BM25 解决不了的题（dev-005 词法盲区），
 * 但 BM25 在这些题上会给出完全无关的结果，把正确答案从第 1 位压到第 7 位。
 * "融合"假设两路各有独家本事，当一路明显更弱时，融合就是拖后腿。
 *
 * 所以调权重前先问一句：这一路真的在补另一路的短板吗？
 * 如果答案是"不"，正确的做法是别融合，而不是调权重。
 */
export function reciprocalRankFusion(
  resultSets: Retrieved[][],
  k = 60,
  /**
   * 每路的权重，与 resultSets 一一对应。
   * 平局时还会用"在最好那一路里的排名"打破，不靠插入顺序——
   * 早先版本只比分数，两路都排第 1 时分数完全相同，
   * sort 的稳定性让先传入的那一路永远赢，这是个隐蔽的实现缺陷。
   */
  weights: number[] = [],
): Retrieved[] {
  const scores = new Map<string, { item: Retrieved; score: number; bestRank: number }>();

  resultSets.forEach((results, setIndex) => {
    const weight = weights[setIndex] ?? 1;

    results.forEach((item, index) => {
      // 用内容 + 来源做去重键：同一块被两路都召回时要累加分数
      const key = `${String(item.metadata.source)}::${item.pageContent}`;
      const rank = index + 1;
      const entry = scores.get(key) ?? { item, score: 0, bestRank: Number.POSITIVE_INFINITY };

      entry.score += weight / (k + rank);
      entry.bestRank = Math.min(entry.bestRank, rank);
      scores.set(key, entry);
    });
  });

  return [...scores.values()]
    .sort((a, b) => b.score - a.score || a.bestRank - b.bestRank)
    .map((entry) => ({ ...entry.item, score: entry.score }));
}
