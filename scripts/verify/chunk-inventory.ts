/**
 * 切分结果的行为基线。
 *
 * 每一行能跨机器对上，是因为三件事都跟运行位置无关：
 * 路径相对语料根，并且一律用 /；
 * metadata 只留下排好序的键名，不写值（source 的值是绝对路径，一换目录就变）；
 * 正文用 UTF-8 的 sha1，不写原文。
 *
 * 用法：
 *   vpx ./scripts/verify/chunk-inventory.ts
 *
 * 摄取失败的文件写到 stderr。退出码仍是 0，stdout 只留成功切出来的块。
 */
import { createHash } from "node:crypto";
import path from "node:path";
import { ingestDirectory } from "../../src/ingest/index.ts";

const ROOT = path.resolve(import.meta.dirname, "../../data/samples");

interface InventoryLine {
  relative: string;
  ordinal: number;
  keys: string;
  hash: string;
}

const results = await ingestDirectory(ROOT, { concurrency: 4 });
const lines: InventoryLine[] = [];

for (const result of results) {
  if (!result.ok) {
    console.error(`警告 ${result.error.source}: ${result.error.reason}`);
    continue;
  }

  const relative = path.relative(ROOT, result.value.source).split(path.sep).join("/");
  result.value.chunks.forEach((chunk, index) => {
    lines.push({
      relative,
      ordinal: index + 1,
      keys: Object.keys(chunk.metadata).sort().join(","),
      hash: createHash("sha1").update(chunk.pageContent, "utf8").digest("hex"),
    });
  });
}

// 码元序，不走 localeCompare：默认区域设置在 Windows 和 Linux 上不一样，基线会对不齐。
lines.sort((left, right) => {
  if (left.relative < right.relative) return -1;
  if (left.relative > right.relative) return 1;
  return left.ordinal - right.ordinal;
});

for (const line of lines) {
  console.log(`${line.relative} ${line.ordinal} ${line.keys} ${line.hash}`);
}
console.log(String(lines.length));
