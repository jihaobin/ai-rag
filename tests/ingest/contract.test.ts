import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import {
  ingest,
  ingestDirectory,
  type IngestOutcome,
  type IngestResult,
} from "../../src/ingest/index.ts";
import { tempDir } from "../helpers/temp.ts";
import { writeTree } from "../helpers/write.ts";

const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function unwrap(result: IngestResult): IngestOutcome {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error.reason);
  return result.value;
}

function longBody(marker: string): string {
  return Array.from({ length: 12 }, (_, index) => {
    return `${marker} 第${index}段 ${"正文句子。".repeat(8)}`;
  }).join("\n\n");
}

describe("ingest 契约", () => {
  it("不支持的扩展名失败，原因里能看出格式不被接受", async () => {
    const dir = await tempDir();
    const file = path.join(dir, "picture.png");
    await writeTree(dir, { "picture.png": PNG_MAGIC });

    const result = await ingest({ kind: "path", path: file });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.reason).toContain("不支持的格式");
  });

  it("支持的空文本文件失败，原因里能看出没有文本", async () => {
    const dir = await tempDir();
    const file = path.join(dir, "empty.txt");
    await writeTree(dir, { "empty.txt": "" });

    const result = await ingest({ kind: "path", path: file });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.reason).toContain("没有可提取的文本");
  });

  it("两节都会被切开的 Markdown 里，一块不会同时带上两个标题", async () => {
    const dir = await tempDir();
    const file = path.join(dir, "guide.md");
    const headings = ["安装步骤", "故障排查"] as const;
    await writeTree(dir, {
      "guide.md": [
        `# ${headings[0]}\n\n${longBody("甲节")}`,
        `# ${headings[1]}\n\n${longBody("乙节")}`,
      ].join("\n\n"),
    });

    const value = unwrap(await ingest({ kind: "path", path: file }));
    expect(value.kind).toBe("markup");
    expect(value.format).toBe("md");

    for (const chunk of value.chunks) {
      expect(chunk.metadata.source).toBe(file);
      expect(chunk.metadata.kind).toBe("markup");
      const present = headings.filter((heading) => chunk.pageContent.includes(heading));
      expect(present).toHaveLength(1);
      expect(chunk.metadata.heading).toBe(present[0]);
    }

    for (const heading of headings) {
      const owned = value.chunks.filter((chunk) => chunk.pageContent.includes(heading));
      expect(owned.length).toBeGreaterThan(1);
    }
  });

  it("带表头的 CSV 每个数据行一块，行号从 2 起，正文含该行 id", async () => {
    const dir = await tempDir();
    const file = path.join(dir, "rows.csv");
    const ids = ["s-100", "s-200", "s-300"];
    await writeTree(dir, {
      "rows.csv": `id,name\n${ids.map((id, index) => `${id},名称${index}`).join("\n")}\n`,
    });

    const value = unwrap(await ingest({ kind: "path", path: file }));
    expect(value.kind).toBe("record");
    expect(value.chunks).toHaveLength(3);
    value.chunks.forEach((chunk, index) => {
      expect(chunk.metadata.row).toBe(index + 2);
      expect(chunk.pageContent).toContain(ids[index]);
    });
  });

  it("Blob 没有真实文件时，来源等于 displayName，并且能切出块", async () => {
    const displayName = "课堂笔记";
    const blob = new Blob(["# 标题\n\n有一段正文。\n"], { type: "text/markdown" });

    const value = unwrap(await ingest({ kind: "blob", blob, displayName }));
    expect(value.source).toBe(displayName);
    expect(value.chunks.length).toBeGreaterThan(0);
  });

  it("目录里不支持的文件被跳过，不记成失败", async () => {
    const dir = await tempDir();
    await writeTree(dir, {
      "a.md": "# 甲\n\n一段正文。\n",
      "nested/b.csv": "id,name\nr-1,甲\n",
      "c.png": PNG_MAGIC,
    });

    const results = await ingestDirectory(dir);
    expect(results).toHaveLength(2);
    const endings = results.map((result) => {
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error.reason);
      const name = result.value.source.replaceAll("\\", "/").split("/").pop();
      if (!name) throw new Error(result.value.source);
      return name;
    });
    expect(endings.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0))).toEqual([
      "a.md",
      "b.csv",
    ]);
  });

  it("每个文件都失败且出错即停时，返回数组没有空洞", async () => {
    const dir = await tempDir();
    await writeTree(dir, {
      "e1.txt": "",
      "e2.txt": "",
      "e3.txt": "",
      "e4.txt": "",
    });

    const results = await ingestDirectory(dir, { continueOnError: false, concurrency: 1 });
    expect(results).toHaveLength(4);
    for (let index = 0; index < results.length; index += 1) {
      const result = results[index];
      expect(result).toBeDefined();
      expect(result?.ok).toBe(false);
    }
    expect(
      results.some((result) => result?.ok === false && result.error.reason.includes("提前中止")),
    ).toBe(true);
  });

  it("maxChunksPerFile 只留下文档顺序里的前两节", async () => {
    const dir = await tempDir();
    const file = path.join(dir, "six.md");
    const headings = ["第一节", "第二节", "第三节", "第四节", "第五节", "第六节"];
    await writeTree(dir, {
      "six.md": headings.map((heading) => `# ${heading}\n\n${heading}的正文。`).join("\n\n"),
    });

    const value = unwrap(await ingest({ kind: "path", path: file }, { maxChunksPerFile: 2 }));
    expect(value.chunks).toHaveLength(2);
    expect(value.chunks.map((chunk) => chunk.metadata.heading)).toEqual(["第一节", "第二节"]);
    expect(value.chunks[0]?.pageContent).toContain("第一节");
    expect(value.chunks[1]?.pageContent).toContain("第二节");
  });
});
