/**
 * 评测集的数据结构。
 *
 * 设计上的核心决定：**证据标位置，不标 chunk id**。
 *
 * 如果把正确答案标成 "students.csv 第 3 个块"，那么只要改一次块长、
 * 或者给 CSV 加一个字段，所有 chunk 的编号都会变，整套评测集一次性作废。
 * 而"薛若兰这一行在 students.csv 第 2 行"是稳定的事实，
 * 无论怎么切分、换什么 embedding、换什么向量库，它都成立。
 *
 * 所以 gold 标的是原文里的位置（文件 + 行/页/工作表/路径），
 * 评测时再把位置映射到块——只要块的 metadata 覆盖了这个位置就算命中。
 * 恰好 ingest 模块已经把 source / page / row / sheet / path 全部写进 metadata 了。
 */

/** 题型。分型统计比看总分重要得多：不同类型的失败原因完全不同。 */
export type CaseType =
  /** 单个事实，一个块里就能找到答案 */
  | "lookup"
  /** 需要跨多条记录计算，比如求平均、找最大 */
  | "aggregate"
  /** 需要两跳：先查 A 得到 B，再用 B 查 C */
  | "multi-hop"
  /** 依赖时间先后，要区分新旧记录 */
  | "temporal"
  /** 语料里根本没有答案。用来测模型会不会编，检索会不会硬凑 */
  | "unanswerable";

/**
 * 一条证据的位置。
 *
 * 只需填能定位到它的最小字段集：
 * - 表格类：source + row（Excel 再加 sheet）
 * - 长文类：source + page，或者 source + heading
 * - JSON：source + path
 */
export interface GoldEvidence {
  /** 文件名子串，比如 "students.csv"。用子串是为了不依赖绝对路径 */
  source: string;
  /** PDF 页码，1 基 */
  page?: number;
  /** PPTX / ODP 的幻灯片序号，1 基 */
  slide?: number;
  /** 表格行号，1 基（含表头那行） */
  row?: number;
  /** Excel 工作表名 */
  sheet?: string;
  /** JSON 路径，如 "$.database.pool.max"。按前缀匹配，$[0] 能匹配 $[0].code */
  path?: string;
  /** 章节标题，按包含匹配 */
  heading?: string;
  /** 必须出现的原文片段，用于在位置匹配之外再做一次内容核对 */
  mustContain?: string;
}

export interface EvalCase {
  /** 稳定 id，加进 test 集之后就不要改 */
  id: string;
  /** 用户会怎么问。要口语化，不要照抄原文措辞 */
  question: string;
  type: CaseType;
  /**
   * 证据位置。空数组 = 无答案题（语料里确实没有这个信息）。
   * 无答案题不参与检索指标计算，单独统计。
   */
  gold: GoldEvidence[];
  /** 参考答案。只写要点即可，不需要完整句子 */
  answer?: string;
  /**
   * 出题理由。半年后回来看你会忘了为什么有这条用例，
   * 尤其是"刻意构造的难例"，不写理由就会被当成错误标注删掉。
   */
  notes?: string;
}

/** 检索返回的单条结果。只依赖 metadata，不依赖任何具体向量库的类型。 */
export interface Retrieved {
  pageContent: string;
  metadata: Record<string, unknown>;
  score?: number;
}

/** 检索器。评测只管调用它，不关心背后是向量库、BM25 还是混合检索。 */
export type Retriever = (query: string, k: number) => Promise<Retrieved[]>;
