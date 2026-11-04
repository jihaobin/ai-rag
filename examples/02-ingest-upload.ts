/**
 * 场景二：处理上传文件（Blob 来源，没有真实路径）。
 *
 * Web 服务里最常见的形态：用户从浏览器上传一个文件，
 * 你手上只有一个内存中的 Blob 和它的原始文件名，磁盘上根本没有这个文件。
 *
 * 这就是 Source 类型存在的理由——如果 ingest 只接受 string 路径，
 * 上传场景就得先把 Blob 落盘到临时目录、再传路径、再删临时文件，
 * 多三次 IO，还多一堆清理失败的可能。
 *
 * 运行：vpx ./examples/02-ingest-upload.ts
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ingest, supportedExtensions } from "../src/ingest/index.ts";

const SAMPLES = path.resolve(import.meta.dirname, "../data/samples");

/** 模拟"用户上传了这几个文件"。真实场景里这些 Blob 来自 multipart 解析。 */
const UPLOADS = [
  { file: "student-handbook.pdf", mime: "application/pdf" },
  {
    file: "students.xlsx",
    mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  },
  {
    file: "annual-report.pptx",
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  },
];

async function main() {
  console.log(`模块支持 ${supportedExtensions().length} 种扩展名\n`);

  for (const upload of UPLOADS) {
    // 从磁盘读出字节，包成 Blob——这一步在真实场景里由框架完成
    const bytes = await readFile(path.join(SAMPLES, upload.file));
    const blob = new Blob([bytes], { type: upload.mime });

    const result = await ingest({
      kind: "blob",
      blob,
      // displayName 必须给：Blob 本身不带文件名，
      // 而扩展名决定了用哪个加载器，也决定了 metadata.source 显示什么
      displayName: upload.file,
    });

    if (!result.ok) {
      console.log(`  ${upload.file} 失败: ${result.error.reason}`);
      continue;
    }

    console.log(`${upload.file}`);
    console.log(
      `  识别为 ${result.value.format}，切分形态 ${result.value.kind}，共 ${result.value.chunks.length} 块`,
    );
    console.log(`  source 记为: ${result.value.chunks[0]?.metadata.source}`);
  }

  // ---------------------------------------------------------------------
  // 上传场景的一个现实问题：文件名可能没有扩展名，
  // 或者扩展名是错的（用户把 .xlsx 改名成 .csv）。
  //
  // 模块的处理方式是：扩展名优先，扩展名缺失时按 MIME 兜底。
  // 但 MIME 也不可信——它是客户端自己声明的。
  // 如果你的系统对准确性要求高，应该在这一层之前做一次文件头嗅探
  // （读前 8 个字节判断真实类型），再决定传什么 displayName。
  // 模块本身不做嗅探，因为它不应该假设自己能读任意字节。
  // ---------------------------------------------------------------------

  console.log("\n没有扩展名时，靠 MIME 兜底：");
  const csvBytes = await readFile(path.join(SAMPLES, "students.csv"));
  const noExtension = await ingest({
    kind: "blob",
    blob: new Blob([csvBytes], { type: "text/csv" }),
    displayName: "upload-20261102", // 没有扩展名
  });
  console.log(
    noExtension.ok
      ? `  成功识别为 ${noExtension.value.format}，${noExtension.value.chunks.length} 块`
      : `  失败: ${noExtension.error.reason}`,
  );
}

await main();
