/**
 * 生成模拟语料：把 content.ts 里的内容落成各种真实文件。
 *
 * 为什么要"真生成"而不是在仓库里直接放二进制文件：
 * 二进制文件在 Git 里既看不清也改不动，评审时只能看到一片乱码。
 * 由脚本生成，内容就以可读的 TypeScript 存在，随时能改能查。
 *
 * 这个文件只做两件事：列出要生成哪些文件，以及 CSV / XLSX / PDF 这三种
 * 只用在这里的落盘方式。演示文稿、RTF、Office 三类的字节构造搬到
 * fixtures/builders.ts 了，因为 tests/regression 要在临时目录里现场造同样的文件，
 * 不能去读 data/samples 这个生成物。
 *
 * 用法：vpx ./scripts/generate-fixtures.ts
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

import { buildOffice, buildOdp, buildPptx, buildRtf } from "./fixtures/builders.ts";
import {
  API_DOC,
  AUDIT_EVENTS,
  COURSE_CATALOG,
  COURSES,
  COURSES_HEADER,
  DECK_SLIDES,
  EPUB_SECTIONS,
  HANDBOOK_SECTIONS,
  NOTICE_HTML,
  RTF_SECTIONS,
  SERVER_LOG,
  SOURCE_CSV_PARSER,
  SOURCE_GRADE_CALC,
  STUDENTS,
  STUDENTS_CLASS_TWO,
  STUDENTS_HEADER,
  SYSTEM_CONFIG,
  TEACHER_NOTES_SECTIONS,
  type Section,
} from "./fixtures/content.ts";

/** 输出目录。放在 data/ 下，和应用自己的数据分开。 */
const OUT = path.resolve(import.meta.dirname, "../data/samples");

const require = createRequire(import.meta.url);

/** 中文字体路径：PDF 不嵌入字体时中文会变成乱码，这是必须的一步。 */
const CJK_FONT_CANDIDATES = [
  "C:/Windows/Fonts/simhei.ttf",
  "C:/Windows/Fonts/simsun.ttc",
  "/System/Library/Fonts/PingFang.ttc",
  "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc",
];

async function main() {
  // 每次重建，避免上一次生成的残留文件混进语料里
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });

  const written: string[] = [];
  const track = async (name: string, data: string | Uint8Array | Buffer) => {
    const file = path.join(OUT, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, data);
    written.push(name);
  };

  // ---- 表格类 ----
  await track("students.csv", toCsv([STUDENTS_HEADER, ...STUDENTS]));
  await track("courses.tsv", toTsv([COURSES_HEADER, ...COURSES]));
  await track("students.xlsx", await buildWorkbook());
  await track("courses.json", JSON.stringify(COURSE_CATALOG, null, 2));
  await track("system-config.json", JSON.stringify(SYSTEM_CONFIG, null, 2));
  await track("audit-events.jsonl", AUDIT_EVENTS.map((event) => JSON.stringify(event)).join("\n"));

  // ---- 长文类 ----
  await track("student-handbook.pdf", await buildPdf(HANDBOOK_SECTIONS, "学生手册"));
  await track("student-handbook.docx", await buildOffice(HANDBOOK_SECTIONS, "docx"));
  await track("teacher-notes.odt", await buildOffice(TEACHER_NOTES_SECTIONS, "odt"));
  await track("lab-safety.rtf", buildRtf(RTF_SECTIONS));
  await track("library-guide.epub", await buildOffice(EPUB_SECTIONS, "epub"));
  await track("server.log", SERVER_LOG);

  // ---- 结构化文本 ----
  await track("api-doc.md", API_DOC);
  await track("notice.html", NOTICE_HTML);

  // ---- 演示文稿 ----
  await track("annual-report.pptx", await buildPptx(DECK_SLIDES));
  await track("annual-report.odp", await buildOdp(DECK_SLIDES));

  // ---- 源码 ----
  await track("src/grade-calc.ts", SOURCE_GRADE_CALC);
  await track("src/csv-parser.ts", SOURCE_CSV_PARSER);

  // ---- 故意放两个"应该被跳过/报错"的文件，用来演示批量的容错 ----
  // 不支持的格式：批量扫描时应被静默跳过，而不是记成一条失败
  await track("unsupported.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  // 支持的格式但内容为空：应返回 ok:false 并说明"没有可提取的文本"
  await track("empty.txt", "");

  console.log(`已生成 ${written.length} 个文件到 data/samples\n`);
  for (const name of written.sort()) console.log("  " + name);
}

// ---------------------------------------------------------------------------
// 表格
// ---------------------------------------------------------------------------

function toCsv(rows: string[][]): string {
  return rows.map((row) => row.map(escapeCsvCell).join(",")).join("\n") + "\n";
}

function toTsv(rows: string[][]): string {
  return rows.map((row) => row.join("\t")).join("\n") + "\n";
}

/** 含逗号、引号、换行的字段必须用双引号包起来，否则解析会错位。 */
function escapeCsvCell(cell: string): string {
  return /[",\r\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

/**
 * 两个工作表：
 * - "全部学生"：主表
 * - "一年一班"：把某个班单独拉出来，验证按工作表断开确实生效
 * 另外故意留一个空列（"备注"全空），验证空列不会让后面的列整体错位。
 */
async function buildWorkbook(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "ai-rag fixtures";

  const all = workbook.addWorksheet("全部学生");
  all.addRow([...STUDENTS_HEADER, "备注"]);
  for (const row of STUDENTS) all.addRow([...row, null]);

  const oneClass = workbook.addWorksheet("一年一班");
  oneClass.addRow(STUDENTS_HEADER);
  for (const row of STUDENTS_CLASS_TWO) oneClass.addRow(row);

  // 表头加粗，纯粹为了让生成出来的文件看起来像真的
  for (const sheet of [all, oneClass]) {
    sheet.getRow(1).font = { bold: true };
    sheet.columns.forEach((column) => {
      column.width = 16;
    });
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

async function buildPdf(sections: Section[], title: string): Promise<Buffer> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);

  const fontPath = CJK_FONT_CANDIDATES.find((candidate) => {
    try {
      require.resolve(candidate);
      return true;
    } catch {
      return false;
    }
  });

  if (!fontPath) {
    throw new Error(
      "找不到可嵌入的中文字体。PDF 不嵌入中文字体时，解析出来会是乱码，\n" +
        "请在 CJK_FONT_CANDIDATES 里加入本机存在的字体路径。",
    );
  }

  const font = await doc.embedFont(await readBinary(fontPath), { subset: true });
  const titleFont = font;

  const PAGE_WIDTH = 595; // A4，单位为 pt
  const PAGE_HEIGHT = 842;
  const MARGIN = 56;
  const LINE_HEIGHT = 18;
  const BODY_SIZE = 11;
  const HEADING_SIZE = 15;

  let page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let y = PAGE_HEIGHT - MARGIN;

  // 超宽的行要手工折行：pdf-lib 的 drawText 不会自动换行
  const drawWrapped = (text: string, size: number, indent = 0) => {
    const maxWidth = PAGE_WIDTH - MARGIN * 2 - indent;

    for (const line of wrapText(text, font, size, maxWidth)) {
      if (y < MARGIN + LINE_HEIGHT) {
        page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
        y = PAGE_HEIGHT - MARGIN;
      }
      page.drawText(line, { x: MARGIN + indent, y, size, font });
      y -= LINE_HEIGHT;
    }
  };

  page.drawText(title, { x: MARGIN, y, size: 22, font: titleFont });
  y -= 40;

  for (const [index, section] of sections.entries()) {
    // 每章新起一页。这不只是为了让排版好看——
    // 分页边界是 PDF 最重要的定位信息，如果整篇只有一页，
    // "第几页"这个 metadata 就形同虚设，示例也演示不出分页效果。
    //
    // 第一章不另起页：否则封面标题独占一页，
    // 会切出一个只有"学生手册"四个字的块，对检索毫无价值。
    if (index > 0) {
      page = doc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      y = PAGE_HEIGHT - MARGIN;
    }

    page.drawText(section.heading, { x: MARGIN, y, size: HEADING_SIZE, font });
    y -= LINE_HEIGHT + 6;

    for (const paragraph of section.paragraphs) {
      drawWrapped(paragraph, BODY_SIZE);
      y -= 8;
    }

    y -= 10;
  }

  return Buffer.from(await doc.save());
}

/** 按实际字形宽度折行。中文没有空格，只能逐字累加宽度。 */
function wrapText(
  text: string,
  font: { widthOfTextAtSize: (t: string, s: number) => number },
  size: number,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let current = "";

  for (const char of text) {
    const candidate = current + char;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && current.length > 0) {
      lines.push(current);
      current = char;
    } else {
      current = candidate;
    }
  }

  if (current) lines.push(current);
  return lines;
}

async function readBinary(file: string): Promise<Buffer> {
  const { readFile } = await import("node:fs/promises");
  return readFile(file);
}

await main();
