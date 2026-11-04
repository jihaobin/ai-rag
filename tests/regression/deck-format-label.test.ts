import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { ingest } from "../../src/ingest/index.ts";
import { buildOdp } from "../../scripts/fixtures/builders.ts";
import { tempDir } from "../helpers/temp.ts";
import { writeTree } from "../helpers/write.ts";
import type { Slide } from "../../scripts/fixtures/content.ts";

describe("演示文稿的格式标签", () => {
  it("ODP 入库后格式是 odp，不是 pptx", async () => {
    const dir = await tempDir();
    const slides: Slide[] = [
      { title: "第一页标题", bullets: ["甲要点一", "甲要点二", "甲要点三"] },
      { title: "第二页标题", bullets: ["乙要点一", "乙要点二", "乙要点三"] },
      { title: "第三页标题", bullets: ["丙要点一", "丙要点二", "丙要点三"] },
    ];
    await writeTree(dir, { "notes.odp": await buildOdp(slides) });

    const result = await ingest({ kind: "path", path: path.join(dir, "notes.odp") });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.format).toBe("odp");
    expect(result.value.chunks).toHaveLength(3);
    for (const chunk of result.value.chunks) {
      expect(chunk.metadata.format).toBe("odp");
    }
  });
});
