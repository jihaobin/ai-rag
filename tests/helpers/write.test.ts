import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { tempDir } from "./temp.ts";
import { writeTree } from "./write.ts";

describe("writeTree", () => {
  it("嵌套路径会建出来，字符串和字节都原样落盘，同名键再次写入会覆盖", async () => {
    const root = await tempDir();
    const text = "你好\n第二行";
    const bytes = new Uint8Array([0, 255, 10, 0xef, 0xbb]);

    await writeTree(root, {
      "nested/dir/note.txt": text,
      "nested/bin.dat": bytes,
    });

    const textPath = path.join(root, "nested", "dir", "note.txt");
    const binPath = path.join(root, "nested", "bin.dat");
    expect(await readFile(textPath)).toEqual(Buffer.from(text, "utf8"));
    expect(await readFile(binPath)).toEqual(Buffer.from(bytes));

    await writeTree(root, { "nested/dir/note.txt": "replaced" });
    expect(await readFile(textPath, "utf8")).toBe("replaced");
  });
});
