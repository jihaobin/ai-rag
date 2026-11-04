/**
 * 模拟语料的内容定义。
 *
 * 这里只写"要什么内容"，不关心怎么落成文件——落盘的部分在 generate.ts。
 * 分开的理由很实际：以后想换一套业务数据（比如从学生成绩换成商品目录），
 * 只改这个文件，编码细节一个字都不用动。
 *
 * 内容刻意设计成互相有交叉引用（学生、课程、订单、手册、源码），
 * 这样跑检索例子时能看出"跨格式召回"的效果：
 * 一个关于"薛若兰的数学成绩"的问题，应该同时命中 CSV、Excel 和 PDF 三个来源。
 */

// ---------------------------------------------------------------------------
// 表格类：一行一条记录
// ---------------------------------------------------------------------------

export const STUDENTS_HEADER = ["学号", "姓名", "性别", "班级", "语文", "数学", "英语", "物理"];

export const STUDENTS: string[][] = [
  ["20260001", "薛若兰", "女", "一年一班", "80", "66", "88", "60"],
  ["20260002", "卢思远", "男", "一年一班", "100", "80", "88", "62"],
  ["20260003", "顾梓涵", "女", "一年一班", "119", "86", "103", "97"],
  ["20260004", "覃慧敏", "女", "一年二班", "105", "84", "96", "87"],
  ["20260005", "谢雨涵", "女", "一年二班", "66", "79", "72", "82"],
  ["20260006", "周梓涵", "女", "一年二班", "120", "62", "71", "77"],
  ["20260007", "武雅婷", "女", "一年三班", "77", "80", "101", "70"],
  ["20260008", "郝修远", "男", "一年三班", "86", "97", "91", "105"],
  ["20260009", "孙雨涵", "女", "一年三班", "59", "60", "86", "40"],
  ["20260010", "郝建国", "男", "二年一班", "59", "81", "59", "77"],
  ["20260011", "姜雅婷", "女", "二年一班", "67", "81", "94", "81"],
  ["20260012", "田娜", "女", "二年一班", "93", "88", "97", "61"],
];

/** Excel 的第二张表：把同一个班的成绩单独拉出来，验证"按工作表分开"确实生效。 */
export const STUDENTS_CLASS_TWO = [
  ["20260013", "胡承泽", "男", "一年一班", "78", "82", "92", "91"],
  ["20260014", "韦亦辰", "男", "一年二班", "93", "78", "89", "64"],
];

export const COURSES_HEADER = ["课程号", "课程名称", "学分", "任课教师", "适用年级"];

export const COURSES: string[][] = [
  ["C101", "高等数学", "4", "张伟", "一年级"],
  ["C102", "大学物理", "3", "李静", "一年级"],
  ["C103", "数据结构", "4", "王强", "二年级"],
  ["C104", "数据库原理", "3", "陈晓", "二年级"],
  ["C105", "操作系统", "4", "刘洋", "三年级"],
];

// ---------------------------------------------------------------------------
// JSON：对象数组 + 嵌套对象 + JSONL
// ---------------------------------------------------------------------------

export const COURSE_CATALOG = [
  {
    code: "C101",
    name: "高等数学",
    credits: 4,
    teacher: "张伟",
    textbook: { isbn: "978-7-04-039663-3", title: "高等数学（第七版）", pages: 428 },
    prerequisite: [],
    tags: ["基础课", "必修"],
  },
  {
    code: "C102",
    name: "大学物理",
    credits: 3,
    teacher: "李静",
    textbook: { isbn: "978-7-04-047274-0", title: "大学物理学", pages: 356 },
    prerequisite: ["C101"],
    tags: ["基础课", "必修"],
  },
  {
    code: "C103",
    name: "数据结构",
    credits: 4,
    teacher: "王强",
    textbook: { isbn: "978-7-111-40701-1", title: "数据结构与算法分析", pages: 512 },
    prerequisite: ["C101"],
    tags: ["专业课", "必修"],
  },
];

/** 嵌套很深的对象：验证扁平化后能保住完整路径，而不是丢成一堆裸值。 */
export const SYSTEM_CONFIG = {
  database: {
    host: "127.0.0.1",
    port: 5432,
    name: "gradebook",
    pool: { min: 2, max: 20, idleTimeoutMs: 30000 },
  },
  cache: { driver: "redis", host: "127.0.0.1", port: 6379, ttlSeconds: 300 },
  features: {
    export: { enabled: true, formats: ["xlsx", "pdf", "csv"] },
    notify: { enabled: false, channels: ["email"] },
  },
};

/** JSONL：一行一个事件，验证行式解析不会被整体 parse 拖累。 */
export const AUDIT_EVENTS = [
  {
    at: "2026-10-01T09:12:00Z",
    actor: "张伟",
    action: "录入成绩",
    target: "20260001",
    course: "高等数学",
  },
  {
    at: "2026-10-01T09:15:00Z",
    actor: "李静",
    action: "修改成绩",
    target: "20260005",
    course: "大学物理",
  },
  {
    at: "2026-10-02T10:03:00Z",
    actor: "王强",
    action: "导出报表",
    target: "一年一班",
    course: "-",
  },
];

// ---------------------------------------------------------------------------
// 长文正文：PDF / DOCX / ODT / RTF / EPUB / TXT / Markdown
// ---------------------------------------------------------------------------

export interface Section {
  heading: string;
  paragraphs: string[];
}

/** 学生手册：被渲染成 PDF 和 DOCX 两种格式，验证同内容跨格式的一致性。 */
export const HANDBOOK_SECTIONS: Section[] = [
  {
    heading: "第一章 学籍管理",
    paragraphs: [
      "新生入学后须在两周内完成学籍注册，逾期未注册者按自动放弃入学资格处理。注册需提交录取通知书、身份证原件及复印件各一份。",
      "学生学籍信息如需变更（姓名、身份证号、家庭住址），应在变更发生后十个工作日内提交书面申请，由教务处审核后在五个工作日内更新。",
      "休学累计不得超过两年。复学时须提交县级以上医院出具的康复证明或相应情况说明，经院系同意后报教务处备案。",
    ],
  },
  {
    heading: "第二章 成绩评定",
    paragraphs: [
      "课程成绩由平时成绩与期末考试成绩组成，平时成绩占比不得低于百分之三十、不高于百分之五十。具体比例由任课教师在开课前公布。",
      "总评成绩低于六十分者为不及格，须参加补考。补考仍不及格者须重修该课程。重修成绩按实际得分记载，并在成绩单上标注“重修”。",
      "学生对成绩有异议的，可在成绩公布后五个工作日内向开课院系提出复核申请。复核仅检查登分与合分是否有误，不重新评阅答卷。",
    ],
  },
  {
    heading: "第三章 毕业与学位",
    paragraphs: [
      "学生在规定学习年限内修满培养方案规定的全部学分，且无未解除的纪律处分，准予毕业并发给毕业证书。",
      "申请学士学位须同时满足：平均学分绩点不低于二点零、毕业论文成绩达到中等以上、通过学位外语考试。",
      "结业学生在结业后两年内可回校补修未通过课程，达到毕业要求后换发毕业证书，但不授予学位。",
    ],
  },
];

/** 教师须知：只做成 ODT，验证 OpenDocument 文本文档按标题切节。 */
export const TEACHER_NOTES_SECTIONS: Section[] = [
  {
    heading: "开课前准备",
    paragraphs: [
      "开课前一周须在教务系统提交教学日历，注明每次课的教学内容、作业安排与考核方式。",
      "课程大纲应包含课程目标、先修要求、教材与参考书目、评分细则四部分，经教研室主任审核后发布。",
    ],
  },
  {
    heading: "期末材料归档",
    paragraphs: [
      "考试结束后两周内，须将试卷分析表、成绩单、平时成绩原始记录一并提交教务处归档。",
      "试卷分析表应包含成绩分布、试题难度分析、教学改进措施三项内容，不得只填平均分。",
    ],
  },
];

/** RTF 用的短文：格式本身很老，验证 heading 边界在它上面也成立。 */
export const RTF_SECTIONS: Section[] = [
  {
    heading: "实验室安全须知",
    paragraphs: [
      "进入实验室必须穿戴实验服，长发须束起，不得穿拖鞋、短裤。",
      "使用易燃易爆试剂时严禁明火，操作须在通风橱内完成。",
    ],
  },
  {
    heading: "事故处理",
    paragraphs: [
      "发生化学品溅入眼睛时，立即用洗眼器冲洗十五分钟以上，并送医。",
      "试剂泄漏应先疏散人员，再用吸附材料处理，不得直接用水冲洗。",
    ],
  },
];

/** EPUB 用的章节：一本小册子，验证电子书按章切分。 */
export const EPUB_SECTIONS: Section[] = [
  {
    heading: "图书馆使用指南",
    paragraphs: [
      "本馆开放时间为周一至周五八点至二十二点，周末九点至十八点。法定节假日另行通知。",
      "借阅图书须刷校园卡，本科生一次最多借阅十册，借期三十天，可续借两次，每次十五天。",
    ],
  },
  {
    heading: "逾期与赔偿",
    paragraphs: [
      "逾期未还者按每册每天零点二元计收滞纳金，累计不超过该书原价。",
      "图书污损或遗失，须购买同一版本新书赔偿；无法购得的，按原价三倍赔偿。",
    ],
  },
  {
    heading: "电子资源",
    paragraphs: [
      "校外访问电子数据库须先登录图书馆统一认证平台，认证有效期七天。",
      "严禁批量下载文献，一经发现将暂停该账号全部电子资源访问权限三个月。",
    ],
  },
];

/** TXT：无结构的纯日志，验证 prose 兜底。 */
export const SERVER_LOG = [
  "2026-10-01 08:00:01 INFO  server started, pid=4821, port=8080",
  "2026-10-01 08:00:02 INFO  database connection pool initialized, size=20",
  "2026-10-01 08:12:33 WARN  slow query detected, table=grades, elapsed=2.4s",
  "2026-10-01 08:12:40 INFO  cache warmed, keys=1842",
  "2026-10-01 09:30:11 ERROR failed to send notification email, retry=1, reason=connection timeout",
  "2026-10-01 09:30:21 INFO  notification email sent after retry, recipient=zhangwei@example.edu",
  "2026-10-01 14:05:00 INFO  report export finished, format=xlsx, rows=1024",
  "2026-10-01 18:00:00 INFO  server stopped gracefully",
].join("\n");

/** Markdown：带多级标题，验证"先按标题切节、超长再递归切"。 */
export const API_DOC = `# 成绩服务 API

## 概览

成绩服务负责学生成绩的录入、查询与统计，对外提供 HTTP 接口。
所有接口均需在请求头携带 \`Authorization: Bearer <token>\`。

## 查询成绩

\`GET /api/grades/{studentId}\` 返回指定学生的全部成绩。

响应字段说明：

- \`courseCode\` 课程号
- \`score\` 成绩，范围 0 到 120
- \`term\` 学期，形如 \`2026-2027-1\`

若学号不存在，返回 \`404\`，响应体为 \`{"error":"student not found"}\`。

## 录入成绩

\`POST /api/grades\` 提交一条成绩记录。

请求体须包含 \`studentId\`、\`courseCode\`、\`score\` 三个字段。
成绩范围外的值会返回 \`400\`，并且不会写入数据库。

同一学生对同一课程重复录入时，后一次覆盖前一次，同时写入审计日志。

## 统计

\`GET /api/stats/class/{classId}\` 返回班级各科平均分、最高分、最低分。

统计结果按课程号排序，缺失成绩的学生不计入平均分分母。
`;

// ---------------------------------------------------------------------------
// 源码：验证按函数/类边界切
// ---------------------------------------------------------------------------

export const SOURCE_GRADE_CALC = `/** 把百分制成绩转换为绩点。 */
export function scoreToGpa(score: number): number {
  if (score >= 90) return 4.0;
  if (score >= 85) return 3.7;
  if (score >= 82) return 3.3;
  if (score >= 78) return 3.0;
  if (score >= 75) return 2.7;
  if (score >= 72) return 2.3;
  if (score >= 68) return 2.0;
  if (score >= 64) return 1.5;
  if (score >= 60) return 1.0;
  return 0;
}

/** 计算加权平均绩点。未通过（绩点为 0）的课程不计入分母。 */
export function weightedGpa(courses: Array<{ credits: number; score: number }>): number {
  let totalCredits = 0;
  let totalPoints = 0;

  for (const course of courses) {
    const gpa = scoreToGpa(course.score);
    if (gpa === 0) continue;
    totalCredits += course.credits;
    totalPoints += gpa * course.credits;
  }

  return totalCredits === 0 ? 0 : totalPoints / totalCredits;
}
`;

export const SOURCE_CSV_PARSER = `import { readFile } from "node:fs/promises";

export interface ParsedRow {
  line: number;
  values: Record<string, string>;
}

/** 解析带表头的 CSV。引号内的逗号不会被当作分隔符。 */
export async function parseCsv(path: string): Promise<ParsedRow[]> {
  const raw = await readFile(path, "utf8");
  const lines = raw.replace(/^\\uFEFF/, "").split(/\\r?\\n/).filter(Boolean);
  const [headerLine, ...dataLines] = lines;
  if (!headerLine) return [];

  const header = splitCsvLine(headerLine);
  return dataLines.map((line, index) => {
    const cells = splitCsvLine(line);
    const values: Record<string, string> = {};
    header.forEach((key, i) => {
      values[key] = cells[i] ?? "";
    });
    return { line: index + 2, values };
  });
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;

  for (const char of line) {
    if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      out.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  out.push(current);
  return out.map((cell) => cell.trim());
}
`;

// ---------------------------------------------------------------------------
// HTML：验证"先剥脚本样式，再按标题切节"
// ---------------------------------------------------------------------------

export const NOTICE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>关于 2026 学年春季学期选课的通知</title>
  <style>
    body { font-family: sans-serif; }
    .hidden { display: none; }
  </style>
  <script>window.__TRACKER__ = { id: "ua-12345" };</script>
</head>
<body>
  <nav>首页 | 通知公告 | 教务系统 | 联系方式</nav>

  <h1>关于 2026 学年春季学期选课的通知</h1>
  <p>各院系、全体本科生：2026 学年春季学期选课将于十二月一日开始，请按时完成。</p>

  <h2>选课时间</h2>
  <p>第一轮选课：十二月一日九点至十二月三日十七点。</p>
  <p>第二轮补选：十二月八日九点至十二月十日十七点。</p>

  <h2>选课规则</h2>
  <ul>
    <li>每学期选课学分不得低于十五学分、不得高于三十学分。</li>
    <li>存在先修要求的课程，须先修完先修课程且成绩合格。</li>
    <li>第一轮为志愿抽签，与提交时间先后无关。</li>
  </ul>

  <h2>注意事项</h2>
  <p>选课结束后不再受理退课申请，请务必核对课程时间是否有冲突。</p>

  <form action="/api/enroll"><input name="q"><button>搜索</button></form>
  <footer>版权所有 © 教务处</footer>
</body>
</html>
`;

// ---------------------------------------------------------------------------
// PPTX / ODP：一页幻灯片一块
// ---------------------------------------------------------------------------

export interface Slide {
  title: string;
  bullets: string[];
}

export const DECK_SLIDES: Slide[] = [
  {
    title: "2026 年度教学工作总结",
    bullets: ["汇报单位：教务处", "汇报时间：2026 年 12 月"],
  },
  {
    title: "本年度主要成果",
    bullets: ["新增国家级一流课程 4 门", "学生平均绩点提升至 3.12", "课程评价满意度 92.4%"],
  },
  {
    title: "存在问题",
    bullets: ["大班课课堂互动不足", "实践环节学时占比偏低", "成绩录入仍有手工环节"],
  },
  {
    title: "下一年度计划",
    bullets: ["推行小班研讨课", "实践学时提高至 30%", "成绩录入全面对接教务系统"],
  },
];
