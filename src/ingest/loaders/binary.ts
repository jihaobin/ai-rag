import { readFile } from "node:fs/promises";
import type { Source } from "../types.ts";

/**
 * 读取二进制的统一入口：PDF / Office / EPUB 都走这里。
 *
 * 单独放一个文件而不是塞进某个 loader，是因为它是多个 loader 的共用底座。
 * 早先它写在 office.ts 里，结果 pptx.ts 要 import office.ts 才能拿到它，
 * 而 office.ts 又和 pptx.ts 同属一层——这种"从邻居那里借工具"的写法
 * 会在重构时立刻变成循环依赖。共用工具就该有自己的位置。
 */
export async function readBinary(source: Source): Promise<Buffer> {
  if (source.kind === "path") return readFile(source.path);
  return Buffer.from(await source.blob.arrayBuffer());
}

/** 读取文本的统一入口，顺带去掉 BOM。 */
export async function readText(source: Source): Promise<string> {
  const raw =
    source.kind === "path" ? await readFile(source.path, "utf8") : await source.blob.text();
  // BOM 会让第一列的表头变成 "\uFEFF学号"，按列名查就永远查不到
  return raw.replace(/^\uFEFF/, "");
}

/** 来源的人类可读名称：有路径用路径，上传文件用原始文件名。 */
export function describeSource(source: Source): string {
  return source.kind === "path" ? source.path : source.displayName;
}
