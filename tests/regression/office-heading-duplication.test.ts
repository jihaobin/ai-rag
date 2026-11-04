import path from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { ingest } from "../../src/ingest/index.ts";
import { buildOffice } from "../../scripts/fixtures/builders.ts";
import { tempDir } from "../helpers/temp.ts";
import { writeTree } from "../helpers/write.ts";
import type { Section } from "../../scripts/fixtures/content.ts";

describe("Office 标题重复", () => {
  it("ODT 块里不重复出现本节标题", async () => {
    const dir = await tempDir();

    const sections: Section[] = [
      { heading: "第一页标题", paragraphs: ["甲要点一"] },
      { heading: "第二页标题", paragraphs: ["乙要点一"] },
      { heading: "第三页标题", paragraphs: ["丙要点一"] },
    ];
    await writeTree(dir, { "notes.odt": await buildOffice(sections, "odt") });
    const result = await ingest({ kind: "path", path: path.join(dir, "notes.odt") });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.chunks).toHaveLength(3);
    for (const chunk of result.value.chunks) {
      const heading = chunk.metadata.heading;
      const lines = chunk.pageContent.split("\n");
      expect(lines).not.toContain(heading);
    }
  });
});
