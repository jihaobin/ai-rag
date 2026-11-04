import type { Document } from "@langchain/classic/document";
import { chunkCode } from "./chunkers/code.ts";
import { chunkMarkup } from "./chunkers/markup.ts";
import { chunkProse } from "./chunkers/prose.ts";
import { chunkRecords } from "./chunkers/records.ts";
import { extensionOf } from "./registry.ts";
import type { ChunkOptions, ContentKind } from "./types.ts";

/**
 * 默认块长。
 *
 * 400 字对应中文约 250–350 个 token，比常见 embedding 模型 512 token 的上限
 * 留了余量：再大，一块里会混进不相关的段落，语义被稀释；
 * 再小，一条完整论述被拆开，检索回来的全是碎片。
 * 重叠 60（约 15%）用来接住被切断的句子，不至于让交界处的半句话彻底丢失。
 */
export const DEFAULT_CHUNK: ChunkOptions = { size: 400, overlap: 60 };

/**
 * 记录类的上限。单独给一份而不是复用 DEFAULT_CHUNK：
 * 400 是"切分目标"，而表格一行本来就在一百字以内，
 * 共用一份默认值的话，将来调长文块长时会顺手把记录也拖长，
 * 记录类一旦被拖长就会跨行合并，语义就乱了。
 */
export const RECORD_CHUNK: ChunkOptions = { size: 800, overlap: 0 };

/**
 * 按内容形态分派切分器。
 *
 * 这是"格式"与"切法"之间唯一的接缝：注册表只声明 kind，
 * 具体怎么切全在这里决定。想换某个形态的切法，只改一个分支，
 * 所有属于该形态的格式一起生效——这就是按形态而不是按扩展名分类的收益。
 */
export async function chunkDocuments(
  documents: Document[],
  kind: ContentKind,
  options: ChunkOptions,
  sourceName: string,
): Promise<Document[]> {
  switch (kind) {
    case "record":
      // 标识列要跟着超长记录走，否则切碎后就不知道这一块属于谁
      return chunkRecords(documents, options, ["学号", "id", "ID", "编号"]);

    case "markup":
      return chunkMarkup(documents, options);

    case "code":
      return chunkCode(documents, options, extensionOf(sourceName));

    case "unit":
      // unit 类加载器已按自然边界分好（一页幻灯片、一封邮件），原样返回
      return documents;

    case "prose":
    default:
      return chunkProse(documents, options);
  }
}
