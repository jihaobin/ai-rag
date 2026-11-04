/**
 * 手工标注的评测用例：dev 集（开发期随便跑，用来调参）。
 *
 * 这 15 条是种子，不是终点。真正的价值在于它们示范了"一条用例该怎么写"：
 *
 * 1. question 用用户的口吻，不抄原文术语。
 *    反例："学籍注册的时限规定是什么"（抄了"学籍注册"这个词，检索会白送分）
 *    正例："刚入学多久之内要办完注册手续"（同义表达，才测得出语义检索）
 *
 * 2. gold 标位置，不标 chunk id。见 types.ts 里的说明。
 *
 * 3. notes 写清出题理由。半年后你会靠它判断这条题能不能改。
 *
 * 覆盖的 5 种题型里，aggregate / multi-hop / unanswerable 三类是人工刻意构造的，
 * 因为自动出题永远造不出这些——它只会出"一个块里就能找到答案"的简单题。
 */
import type { EvalCase } from "../../src/eval/types.ts";

export const DEV_CASES: EvalCase[] = [
  // ---------------------------------------------------------------------
  // lookup：单个事实，一个块里能找到
  // ---------------------------------------------------------------------

  {
    id: "dev-001",
    question: "薛若兰的数学考了多少分",
    type: "lookup",
    gold: [
      { source: "students.csv", row: 2, mustContain: "薛若兰" },
      { source: "students.xlsx", sheet: "全部学生", row: 2, mustContain: "薛若兰" },
    ],
    answer: "66 分",
    notes: "同一事实存在 CSV 和 Excel 两个来源，两条 gold 都算命中，测跨格式召回",
  },
  {
    id: "dev-002",
    question: "新生最晚什么时候必须把注册手续办完",
    type: "lookup",
    gold: [{ source: "student-handbook.pdf", page: 1, mustContain: "两周内完成学籍注册" }],
    answer: "入学后两周内",
    notes: "问句用'注册手续'而不是原文'学籍注册'，避免关键词白送分",
  },
  {
    id: "dev-003",
    question: "总评考砸了，还有没有补考或者重修的机会",
    type: "lookup",
    gold: [{ source: "student-handbook.pdf", page: 2, mustContain: "补考" }],
    answer: "低于六十分须补考，补考仍不及格须重修",
    notes: "口语化提问，原文是'总评成绩低于六十分者为不及格'",
  },
  {
    id: "dev-004",
    question: "想把书借回家，本科生一次能借几本、能看多久",
    type: "lookup",
    gold: [{ source: "library-guide.epub", heading: "图书馆使用指南", mustContain: "十册" }],
    answer: "最多十册，借期三十天，可续借两次每次十五天",
    notes: "EPUB 来源，验证电子书按章切分后仍能定位",
  },
  {
    id: "dev-005",
    question: "数据库连接池最多开多少个连接",
    type: "lookup",
    gold: [{ source: "system-config.json", path: "$.database.pool.max", mustContain: "20" }],
    answer: "20",
    notes: "深层嵌套 JSON，验证按叶子路径展开后能精确定位到 $.database.pool.max",
  },

  // ---------------------------------------------------------------------
  // aggregate：需要跨多条记录计算
  // ---------------------------------------------------------------------

  {
    id: "dev-006",
    question: "哪个班的数学平均分最高",
    type: "aggregate",
    gold: [
      { source: "students.csv", row: 13 },
      { source: "students.csv", row: 2 },
    ],
    answer: "需要按班级聚合后比较；单块检索答不了，需要先取回多条记录再计算",
    notes:
      "刻意构造。这条用例的价值在于：如果系统只能返回一行，它必然答错——测的是架构而不是 prompt",
  },
  {
    id: "dev-007",
    question: "一共有多少门课是两个学分的",
    type: "aggregate",
    gold: [{ source: "courses.tsv", row: 2 }],
    answer: "需要统计学分列，单条记录不足以回答",
    notes: "测表格类是否可能被整表召回而不是单行返回",
  },

  // ---------------------------------------------------------------------
  // multi-hop：两跳
  // ---------------------------------------------------------------------

  {
    id: "dev-008",
    question: "张伟教的那门课用的是什么教材",
    type: "multi-hop",
    gold: [
      { source: "courses.tsv", row: 2, mustContain: "张伟" },
      { source: "courses.json", path: "$[0]", mustContain: "高等数学（第七版）" },
    ],
    answer: "张伟教高等数学（C101），教材是《高等数学（第七版）》",
    notes: "第一跳从 tsv 找张伟对应课程号，第二跳去 json 查教材。两个来源必须都命中",
  },
  {
    id: "dev-009",
    question: "大学物理有什么先修要求",
    type: "multi-hop",
    gold: [{ source: "courses.json", path: "$[1]", mustContain: "C101" }],
    answer: "先修高等数学（C101）",
    notes: "prerequisite 字段是数组，验证 JSON 渲染时没把它丢掉",
  },

  // ---------------------------------------------------------------------
  // temporal：依赖时间先后
  // ---------------------------------------------------------------------

  {
    id: "dev-010",
    question: "最近一次有人改动成绩是在什么时候",
    type: "temporal",
    // JSONL 的定位字段是 path（$[1] 是第二行），不是 row——
    // 第一次标成 row: 3 时，上界检查直接报"找不到"，
    // 这就是那个诊断步骤的第一个实际收益：在烧 API 配额之前抓到了标注错误。
    gold: [{ source: "audit-events.jsonl", path: "$[1]", mustContain: "李静" }],
    answer: "2026-10-01T09:15:00Z，李静修改了 20260005 的大学物理成绩",
    notes: "JSONL 三条事件里挑最近的一条，测模型有没有按时间排序而不是抓到哪条算哪条",
  },
  {
    id: "dev-011",
    question: "服务器跑的时候出过什么故障",
    type: "temporal",
    gold: [{ source: "server.log", mustContain: "slow query" }],
    answer: "慢查询 2.4 秒；发通知邮件超时一次、重试后成功",
    notes: "日志类无结构文本，测 prose 兜底切分有没有把相关内容切散",
  },

  // ---------------------------------------------------------------------
  // 跨格式一致：同一事实的不同来源
  // ---------------------------------------------------------------------

  {
    id: "dev-012",
    question: "春季选课什么时候开始",
    type: "lookup",
    gold: [{ source: "notice.html", heading: "选课时间", mustContain: "十二月一日" }],
    answer: "十二月一日九点开始第一轮",
    notes: "HTML 来源，验证剥掉 script/style 之后正文仍完整",
  },
  {
    id: "dev-013",
    question: "去年新增了几门国家级一流课程",
    type: "lookup",
    gold: [{ source: "annual-report.pptx", slide: 2, mustContain: "4 门" }],
    answer: "4 门",
    notes: "PPTX 来源。注意这里问的是'国家级一流课程'，只有第 2 张幻灯片有，测按页归组是否生效",
  },

  // ---------------------------------------------------------------------
  // unanswerable：语料里没有，测会不会编
  // ---------------------------------------------------------------------

  {
    id: "dev-014",
    question: "能不能开增值税专用发票",
    type: "unanswerable",
    gold: [],
    notes:
      "整份语料没有任何财务/发票内容。正确行为是明确说'资料里没有'。gold 为空，不参与检索指标，单独统计",
  },
  {
    id: "dev-015",
    question: "图书馆周末几点关门，暑假期间也开放吗",
    type: "unanswerable",
    gold: [],
    notes:
      "半可答：语料提到周末九点至十八点，但完全没提暑假。测模型会不会把'周末时间'当成'暑假也开放'的答案——这类半真半假的坑最容易骗过评测",
  },
];

/** 无答案题单独导出，方便生成 prompt 时做特殊处理 */
export const UNANSWERABLE_IDS = DEV_CASES.filter((item) => item.gold.length === 0).map(
  (item) => item.id,
);
