import { access } from "node:fs/promises";
import { afterAll, describe, expect, it } from "vite-plus/test";
import { tempDir } from "./temp.ts";

const created: string[] = [];

describe("tempDir", () => {
  afterAll(async () => {
    expect(created).toHaveLength(2);
    for (const dir of created) {
      await expect(access(dir)).rejects.toThrow();
    }
  });

  it("两次调用得到两个不同且当时存在的目录", async () => {
    const first = await tempDir();
    const second = await tempDir();
    created.push(first, second);

    expect(first).not.toBe(second);
    await expect(access(first)).resolves.toBeUndefined();
    await expect(access(second)).resolves.toBeUndefined();
  });
});
