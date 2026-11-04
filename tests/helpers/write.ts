import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

/** 相对路径（正斜杠）到文件内容。字符串按 UTF-8 写，Uint8Array 按原始字节写。 */
export type FileTree = Record<string, string | Uint8Array>;

export async function writeTree(root: string, files: FileTree): Promise<void> {
  for (const [relative, content] of Object.entries(files)) {
    const full = path.join(root, ...relative.split("/"));
    await mkdir(path.dirname(full), { recursive: true });
    if (typeof content === "string") {
      await writeFile(full, content, "utf8");
    } else {
      await writeFile(full, content);
    }
  }
}
