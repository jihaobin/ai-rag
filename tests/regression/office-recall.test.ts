import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { ingest } from "../../src/ingest/index.ts";
import { buildOdp, buildRtf } from "../../scripts/fixtures/builders.ts";
import { tempDir } from "../helpers/temp.ts";
import { writeTree } from "../helpers/write.ts";
import type { Section, Slide } from "../../scripts/fixtures/content.ts";

describe("RTF 和 ODP 都能读出正文", () => {
  it("ODP 能读出正文", async () => {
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
    expect(result.value.chunks[0]?.pageContent.split("\n")[0]).toBe("第一页标题");
    expect(result.value.chunks[1]?.pageContent.split("\n")[0]).toBe("第二页标题");
    expect(result.value.chunks[2]?.pageContent.split("\n")[0]).toBe("第三页标题");
  });

  it("RTF 能读出正文", async () => {
    const dir = await tempDir();
    const sections: Section[] = [
      { heading: "第一页标题", paragraphs: ["甲要点一"] },
      { heading: "第二页标题", paragraphs: ["乙要点一"] },
      { heading: "第三页标题", paragraphs: ["丙要点一"] },
    ];
    await writeTree(dir, { "notes.rtf": buildRtf(sections) });
    const result = await ingest({ kind: "path", path: path.join(dir, "notes.rtf") });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.chunks).toHaveLength(3);
    expect(result.value.chunks[0]?.pageContent).toBe("甲要点一");
    expect(result.value.chunks[1]?.pageContent).toBe("乙要点一");
    expect(result.value.chunks[2]?.pageContent).toBe("丙要点一");
  });
});
