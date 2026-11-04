import { RecursiveCharacterTextSplitter } from "@langchain/classic/text_splitter";
import { DocxLoader } from "@langchain/community/document_loaders/fs/docx";
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import { MemoryVectorStore } from "@langchain/classic/vectorstores/memory";

import path from "node:path";

// 1. 加载数据

const loader = new DocxLoader(
  path.resolve(import.meta.dirname, "../data/samples/student-handbook.docx"),
);
const docs = await loader.load();

// 2. 数据切分

const splitter = new RecursiveCharacterTextSplitter({
  chunkSize: 350,
  chunkOverlap: 20,
});
const chunks = await splitter.splitDocuments(docs);

const embeddings = new OpenAIEmbeddings({
  model: process.env.EMBEDDING_MODEL,
  apiKey: process.env.EMBEDDING_API_KEY,
  configuration: { baseURL: process.env.EMBEDDING_BASE_URL },
});

const question = "新生最晚什么时候要把注册手续办完？";

const store = new MemoryVectorStore(embeddings);
await store.addDocuments(chunks); // 内部自己调 embedDocuments，你那行 vectors 可以删掉
const hits = await store.similaritySearchWithScore(question, 3);

const context = hits.map(([doc], i) => `[${i + 1}] ${doc.pageContent}`).join("\n\n");

const llm = new ChatOpenAI({
  model: "workbuddy-ai/deepseek-v4.1-flash",
  apiKey: process.env.API_KEY,
  configuration: { baseURL: process.env.BASE_URL },
});
const answer = await llm.invoke([
  { role: "system", content: "只根据提供的资料回答。资料里没有就说不知道。不要编造。" },
  { role: "user", content: `资料：\n${context}\n\n问题：${question}` },
]);
console.log(answer.content);
