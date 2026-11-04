import { readFile } from "node:fs/promises";
import { Document } from "@langchain/classic/document";
import { describeSource } from "./binary.ts";
import type { LoaderFn, Source } from "../types.ts";

/**
 * JSON 有两种完全不同的形态，处理方式必须分开，否则切出来全是噪音。
 *
 * 1. 对象数组 / JSONL —— 每条一个对象，等同"一行一条记录"。
 * 2. 嵌套对象 —— 一棵树，要按叶子路径展开，每个叶子值一块。
 *
 * 如果统一按字符切，第 1 种会把两条记录切成半条，第 2 种会把 key 和 value 分开，
 * "price: 99" 变成 "price:" 和 "99" 两块，谁都读不懂。
 */
export const loadJson: LoaderFn = async (source) => {
  const text = await readText(source);
  const sourceName = describeSource(source);

  // JSONL：每行一个独立 JSON，不能整体 JSON.parse
  if (looksLikeJsonl(text)) {
    return parseJsonl(text, sourceName);
  }

  const value: unknown = JSON.parse(text);

  if (Array.isArray(value)) {
    return value.map(
      (item, index) =>
        new Document({
          pageContent: renderRecord(item),
          metadata: { source: sourceName, format: "json", path: `$[${index}]`, record: index + 1 },
        }),
    );
  }

  // 顶层数组之外的对象：按叶子路径展开
  return flattenObject(value).map(
    (leaf) =>
      new Document({
        pageContent: `${leaf.path}: ${leaf.value}`,
        metadata: { source: sourceName, format: "json", path: leaf.path },
      }),
  );
};

function looksLikeJsonl(text: string): boolean {
  const lines = text
    .trim()
    .split("\n")
    .filter((line) => line.trim().length > 0);

  // 多行且每行都能单独解析成一个对象，才认定为 JSONL
  if (lines.length < 2) return false;
  return lines.every((line) => {
    try {
      const parsed: unknown = JSON.parse(line);
      return typeof parsed === "object" && parsed !== null;
    } catch {
      return false;
    }
  });
}

function parseJsonl(text: string, sourceName: string): Document[] {
  return text
    .trim()
    .split("\n")
    .filter((line) => line.trim().length > 0)
    .map((line, index) => {
      const parsed: unknown = JSON.parse(line);
      return new Document({
        pageContent: renderRecord(parsed),
        metadata: { source: sourceName, format: "jsonl", path: `$[${index}]`, record: index + 1 },
      });
    });
}

/**
 * 对象渲染成 "key: value" 逐行文本。
 * 保留 key 是关键：模型看到"数学成绩: 80"才知道 80 是什么，
 * 只看到裸值 80 无从判断。
 */
function renderRecord(value: unknown): string {
  if (typeof value !== "object" || value === null) return scalarToText(value);

  return Object.entries(value)
    .filter(([, item]) => item !== null && item !== undefined && item !== "")
    .map(([key, item]) => `${key}: ${describeValue(item)}`)
    .join("\n");
}

/** 嵌套结构压成一行 JSON 保留下来，而不是丢掉——否则列表、标签之类的信息会消失。 */
function describeValue(value: unknown): string {
  if (value !== null && typeof value === "object") return JSON.stringify(value);
  return scalarToText(value);
}

/** 递归展开嵌套对象，只保留叶子，路径用点号连接，便于回查原始位置。 */
function flattenObject(value: unknown, prefix = "$"): Array<{ path: string; value: string }> {
  if (value === null || value === undefined) return [];

  if (Array.isArray(value)) {
    return value.flatMap((item, index) => flattenObject(item, `${prefix}[${index}]`));
  }

  if (typeof value === "object") {
    return Object.entries(value).flatMap(([key, item]) => flattenObject(item, `${prefix}.${key}`));
  }

  const text = scalarToText(value);
  return text ? [{ path: prefix, value: text }] : [];
}

/** 只接受真正的标量，避免把对象 String 成 [object Object] 混进向量库。 */
function scalarToText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return String(value);
  }
  return "";
}

async function readText(source: Source): Promise<string> {
  if (source.kind === "blob") return source.blob.text();
  return readFile(source.path, "utf8");
}
