import path from "node:path";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import { ingestDirectory } from "./ingest/ingest.ts";

const SAMPLES = path.resolve(import.meta.dirname, "../data/samples");

// 1. 加载数据

const results = await ingestDirectory(SAMPLES, {
  // 并发度：PDF 解析是 CPU 密集的，开太高反而更慢
  concurrency: 4,
  // 单文件块数上限，防止一个异常大的文件把向量库冲爆
  maxChunksPerFile: 2000,
  // 块长覆盖：不传就用各格式的默认值
  // chunk: { size: 400, overlap: 60 },
});

if (results.some((result) => result.ok === false)) {
  console.error(results.filter((result) => result.ok === false).map((result) => result.error));
}

const chunks = results.map((result) => (result.ok ? result.value.chunks : [])).flat();

const embeddings = new OpenAIEmbeddings({
  model: process.env.EMBEDDING_MODEL,
  apiKey: process.env.EMBEDDING_API_KEY,
  configuration: { baseURL: process.env.EMBEDDING_BASE_URL },
});

const question = "卢思远同学的各个学科成绩是多少";

const store = new MemoryVectorStore(embeddings);
await store.addDocuments(chunks); // 内部自己调 embedDocuments，你那行 vectors 可以删掉
const hits = await store.similaritySearchWithScore(question, 3);

const context = hits.map(([doc], i) => `[${i + 1}] ${doc.pageContent}`).join("\n\n");

console.log("context", context);

const llm = new ChatOpenAI({
  model: "workbuddy-ai/hy4free",
  apiKey: process.env.API_KEY,
  configuration: { baseURL: process.env.BASE_URL },
});
const answer = await llm.invoke([
  { role: "system", content: "只根据提供的资料回答。资料里没有就说不知道。不要编造。" },
  { role: "user", content: `资料：\n${context}\n\n问题：${question}` },
]);
console.log(answer.content);
