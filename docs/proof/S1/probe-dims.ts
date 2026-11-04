/**
 * 只改维度，不改模型。
 *
 * 三个实验一起跑，因为直接换模型会把两件事混在一起：
 *
 *   1. qwen3-embedding-4b 原始 2560 维，作为标定项。它必须复现 vp run eval 的向量列
 *      （MRR 0.795、hit@1 76.9%），否则下面两行不可信。
 *   2. 同一个模型的向量截到前 1536 / 768 维再重新归一化。qwen3-embedding 是按
 *      Matryoshka 训练的，前 N 维本身就是可用的低维表示，所以这是"只改维度"。
 *   3. nomic-embed-text-v1.5 的 768 维，加不加检索前缀各跑一次。它换来的是模型，
 *      不是维度，用来说明"维度变小"和"换了个模型"是两件事。
 *
 * 用法：
 *   vpx --env-file=.env.local ./docs/proof/S1/probe-dims.ts
 */
import path from "node:path";
import { ingestDirectory } from "../../../src/ingest/index.ts";
import { evaluateRetrieval, type RetrievalMetrics } from "../../../src/eval/metrics.ts";
import type { EvalCase, Retrieved } from "../../../src/eval/types.ts";
import { DEV_CASES } from "../../../scripts/fixtures/eval-cases.ts";

const SAMPLES = path.resolve(import.meta.dirname, "../../../data/samples");
const TOP_K = 10;
const BASE = process.env.EMBEDDING_BASE_URL ?? "";
const KEY = process.env.EMBEDDING_API_KEY ?? process.env.API_KEY ?? "";

async function embed(model: string, input: string[]): Promise<number[][]> {
  const response = await fetch(`${BASE}/embeddings`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model, input }),
  });
  if (!response.ok) throw new Error(`${model} ${response.status} ${await response.text()}`);
  const json = (await response.json()) as { data: Array<{ embedding: number[] }> };
  return json.data.map((item) => item.embedding);
}

/** 截断到前 dims 维后重新归一化。不归一化的话余弦相似度会随维度变化而漂。 */
function truncate(vector: number[], dims: number): number[] {
  const head = vector.slice(0, dims);
  const norm = Math.sqrt(head.reduce((sum, value) => sum + value * value, 0));
  return norm === 0 ? head : head.map((value) => value / norm);
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  return normA === 0 || normB === 0 ? 0 : dot / Math.sqrt(normA * normB);
}

function evaluate(
  cases: EvalCase[],
  chunks: Array<{ pageContent: string; metadata: Record<string, unknown> }>,
  chunkVectors: number[][],
  queryVectors: number[][],
): RetrievalMetrics {
  const byCase = new Map<string, Retrieved[]>();
  cases.forEach((item, index) => {
    const query = queryVectors[index] ?? [];
    byCase.set(
      item.id,
      chunks
        .map((chunk, i) => ({
          pageContent: chunk.pageContent,
          metadata: chunk.metadata,
          score: cosine(query, chunkVectors[i] ?? []),
        }))
        .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
        .slice(0, TOP_K),
    );
  });
  return evaluateRetrieval(cases, byCase, TOP_K);
}

function line(name: string, metrics: RetrievalMetrics) {
  const pct = (value: number) => `${(value * 100).toFixed(1)}%`.padEnd(7);
  console.log(
    `${name.padEnd(34)} hit@1 ${pct(metrics.hitAt1)} hit@5 ${pct(metrics.hitAt5)} MRR ${metrics.mrr.toFixed(3)}`,
  );
}

async function main() {
  const results = await ingestDirectory(SAMPLES, { concurrency: 4 });
  const chunks = results.flatMap((result) => (result.ok ? result.value.chunks : []));
  const cases = DEV_CASES.filter((item) => item.gold.length > 0);

  console.log(`语料 ${chunks.length} 块，可答题 ${cases.length} 条\n`);

  const qwen = "text-embedding-qwen3-embedding-4b";
  // 预处理必须与 vp run eval 一致。langchain 的 OpenAIEmbeddings 默认 stripNewLines: true，
  // 会把换行换成空格；90 块里有 74 块含换行，不照着做基线就对不上（实测差 0.039 MRR）。
  const prepare = (text: string) => text.replace(/\n/g, " ");
  const texts = chunks.map((chunk) => prepare(chunk.pageContent));
  const questions = cases.map((item) => prepare(item.question));

  const qwenChunks = await embed(qwen, texts);
  const qwenQueries = await embed(qwen, questions);

  console.log(`qwen3-embedding-4b，只截维度（${qwenChunks[0]?.length} 维原始）`);
  for (const dims of [2560, 1536, 768]) {
    line(
      `  ${dims} 维`,
      evaluate(
        cases,
        chunks,
        qwenChunks.map((vector) => truncate(vector, dims)),
        qwenQueries.map((vector) => truncate(vector, dims)),
      ),
    );
  }

  console.log(`\nnomic-embed-text-v1.5，换的是模型（768 维）`);
  const nomic = "text-embedding-nomic-embed-text-v1.5";
  const rawChunks = await embed(nomic, texts);
  const rawQueries = await embed(nomic, questions);
  line("  无前缀", evaluate(cases, chunks, rawChunks, rawQueries));

  const preChunks = await embed(
    nomic,
    texts.map((text) => `search_document: ${text}`),
  );
  const preQueries = await embed(
    nomic,
    questions.map((text) => `search_query: ${text}`),
  );
  line("  带 search_query / search_document 前缀", evaluate(cases, chunks, preChunks, preQueries));
}

await main();
