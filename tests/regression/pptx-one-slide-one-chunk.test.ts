import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { ingest } from "../../src/ingest/index.ts";
import { buildPptx } from "../../scripts/fixtures/builders.ts";
import { tempDir } from "../helpers/temp.ts";
import { writeTree } from "../helpers/write.ts";

describe("PPTX 一页一块", () => {
  it("三页得到三块，每块带自己那页的标题", async () => {
    const dir = await tempDir();
    const slides = [
      { title: "第一页标题", bullets: ["甲要点一"] },
      { title: "第二页标题", bullets: ["乙要点一"] },
      { title: "第三页标题", bullets: ["丙要点一"] },
    ];

    await writeTree(dir, { "deck.pptx": await buildPptx(slides) });

    const result = await ingest({ kind: "path", path: path.join(dir, "deck.pptx") });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.chunks).toHaveLength(3);
    expect(result.value.chunks[0]?.pageContent.split("\n")[0]).toBe("第一页标题");
    expect(result.value.chunks[1]?.pageContent.split("\n")[0]).toBe("第二页标题");
    expect(result.value.chunks[2]?.pageContent.split("\n")[0]).toBe("第三页标题");
    expect(result.value.chunks[2]?.metadata.slide).toBe(3);
    expect(result.value.chunks[1]?.metadata.slide).toBe(2);
    expect(result.value.chunks[0]?.metadata.slide).toBe(1);
  });
});
