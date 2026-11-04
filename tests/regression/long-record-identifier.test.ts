import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { ingest } from "../../src/ingest/index.ts";
import { tempDir } from "../helpers/temp.ts";
import { writeTree } from "../helpers/write.ts";

/**
 * 一行的备注列足够长就会触发记录切分。
 *
 * RECORD_CHUNK.size 是 800，所以一行正文必须超过 800 字符才会被切。
 * 200 遍"很长的备注内容。"约 1600 字符，稳定切成多块。
 */
const LONG_NOTE = "很长的备注内容。".repeat(200);

describe("超长记录的标识前缀", () => {
  it("切碎后每一块都带着学号", async () => {
    const dir = await tempDir();
    const studentId = "20260001";
    const csv = [
      "学号,姓名,班级,备注",
      `${studentId},薛若兰,一年一班,${LONG_NOTE}`,
      "20260002,卢思远,一年一班,备注正常",
    ].join("\n");

    await writeTree(dir, { "students.csv": `${csv}\n` });

    const result = await ingest({ kind: "path", path: path.join(dir, "students.csv") });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // 第二行太短不切，所以块数一定大于记录数——先确认真的切开了
    expect(result.value.chunks.length).toBeGreaterThan(2);

    const fromLongRow = result.value.chunks.filter((chunk) => chunk.metadata.row === 2);
    expect(fromLongRow.length).toBeGreaterThan(1);

    const totalParts = fromLongRow[0]?.metadata.parts;
    expect(typeof totalParts).toBe("number");
    expect(fromLongRow).toHaveLength(totalParts as number);

    fromLongRow.forEach((chunk, index) => {
      // 这是 bug 5 的核心：每一块都必须能独立看出自己属于谁
      expect(chunk.pageContent).toContain(`学号: ${studentId}`);
      expect(chunk.metadata.part).toBe(index + 1);
      expect(chunk.metadata.parts).toBe(totalParts);
    });
  });
});
