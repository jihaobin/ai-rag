import { Document } from "@langchain/classic/document";
import type { LoaderFn, Source } from "../types.ts";
import { describeSource, readBinary } from "./binary.ts";

/**
 * 演示文稿：一页幻灯片一块。PPTX 和 ODP 共用这一份实现。
 *
 * 这里的实现藏着一个 officeparser 的坑，值得记下来：
 * `splitBy: "slide"` 只保证"块不跨页"，并不等于"一页一块"。
 * 实测一份 4 页的 PPTX 会切出 23 块——标题、每条要点、页码各成一块，
 * 因为它们都是页面内独立的段落节点。
 *
 * 那样的块对检索是有害的：一条"汇报单位：教务处"单独进向量库，
 * 既检索不到也没人能读懂它是哪一页的。
 * 所以这里自己按 slideNumber 归组，把同页内容拼回一份完整幻灯片。
 *
 * format 故意做成参数而不是写死 "pptx"：
 * 早先 ODP 文件走同一个加载器，结果 metadata 里的 format 全被标成了 pptx，
 * 入库之后按格式过滤就会张冠李戴。
 */
export function createDeckLoader(format: "pptx" | "odp"): LoaderFn {
  return async (source: Source) => {
    const { parseOffice } = await import("officeparser");

    const ast = await parseOffice(new Uint8Array(await readBinary(source)));

    const { value: fragments } = await ast.to("chunks", {
      chunksConfig: {
        strategy: "document-structure",
        splitBy: "slide",
        // 给一个很大的上限，让同一页的内容留在同一块里，
        // 归组工作交给下面的 Map
        maxChunkSize: 20000,
      },
    });

    // 按页码归组，保持原有顺序
    const bySlide = new Map<number, string[]>();
    for (const fragment of fragments) {
      const text = fragment.text.trim();
      if (!text) continue;

      // 页码标记（"1 / 4"）是排版残留，不是内容
      if (/^\d+\s*\/\s*\d+$/.test(text)) continue;

      const key = fragment.metadata.slideNumber ?? 0;
      const bucket = bySlide.get(key) ?? [];
      bucket.push(text);
      bySlide.set(key, bucket);
    }

    return [...bySlide.entries()]
      .sort(([a], [b]) => a - b)
      .map(
        ([slide, parts]) =>
          new Document({
            pageContent: parts.join("\n"),
            metadata: {
              source: describeSource(source),
              format,
              slide,
              slides: bySlide.size,
            },
          }),
      );
  };
}
