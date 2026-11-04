import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { ingest } from "../src/ingest/index.ts";
import { tempDir } from "./helpers/temp.ts";
import { writeTree } from "./helpers/write.ts";

describe("摄取冒烟", () => {
  it("两节 Markdown 经公开入口得到至少两块，且每块带着对应标题", async () => {
    const dir = await tempDir();
    const file = path.join(dir, "handbook.md");
    await writeTree(dir, {
      "handbook.md": "# 安装\n\n先把依赖装上。\n\n# 配置\n\n再把端口改掉。\n",
    });

    const result = await ingest({ kind: "path", path: file });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.chunks.length).toBeGreaterThanOrEqual(2);
    expect(result.value.chunks.some((chunk) => chunk.pageContent.includes("安装"))).toBe(true);
    expect(result.value.chunks.some((chunk) => chunk.pageContent.includes("配置"))).toBe(true);
  });
});
