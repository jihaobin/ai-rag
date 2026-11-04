/**
 * 为什么这里量到 0.756，而 vp run eval 量到 0.795。
 *
 * 差值 0.039 恰好等于 13 条用例里一条从第 1 名掉到第 2 名：
 * (1 - 1/2) / 13 = 0.0385。所以这是排序翻了一条，不是精度问题。
 *
 * 怀疑的对象是 langchain 的 OpenAIEmbeddings：它默认 stripNewLines: true，
 * 会在发请求前把正文里的换行replace 掉。而 docs/proof/S1/probe-dims.ts
 * 是直接打 fetch，原样发送。同一份块，喂给模型的字符串不同，向量就不同。
 *
 * 这个脚本把三种输入喂给同一个模型做对比，确认差的是输入还是别的。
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
const MODEL = "text-embedding-qwen3-embedding-4b";

async function embed(input: string[]): Promise<number[][]> {
  const response = await fetch(`${BASE}/embeddings`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${KEY}` },
    body: JSON.stringify({ model: MODEL, input }),
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  const json = (await response.json()) as { data: Array<{ embedding: number[] }> };
  return json.data.map((item) => item.embedding);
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
    `${name.padEnd(28)} hit@1 ${pct(metrics.hitAt1)} hit@5 ${pct(metrics.hitAt5)} MRR ${metrics.mrr.toFixed(3)}`,
  );
}

async function main() {
  const results = await ingestDirectory(SAMPLES, { concurrency: 4 });
  const chunks = results.flatMap((result) => (result.ok ? result.value.chunks : []));
  const cases = DEV_CASES.filter((item) => item.gold.length > 0);
  const questions = cases.map((item) => item.question);

  const variants: Array<{ name: string; mapper: (text: string) => string }> = [
    { name: "原样发送", mapper: (text) => text },
    { name: "换行换成空格（langchain 默认）", mapper: (text) => text.replace(/\n/g, " ") },
    { name: "换行删掉", mapper: (text) => text.replace(/\n/g, "") },
  ];

  for (const variant of variants) {
    const chunkVectors = await embed(chunks.map((chunk) => variant.mapper(chunk.pageContent)));
    const queryVectors = await embed(questions.map(variant.mapper));
    line(variant.name, evaluate(cases, chunks, chunkVectors, queryVectors));
  }

  const withNewline = chunks.filter((chunk) => chunk.pageContent.includes("\n")).length;
  console.log(`\n含换行的块：${withNewline} / ${chunks.length}`);
}

await main();
