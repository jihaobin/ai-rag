import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { onTestFinished } from "vite-plus/test";

/** 必须在测试函数体内调用，onTestFinished 只能在那里登记清理。 */
export async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "ai-rag-"));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
