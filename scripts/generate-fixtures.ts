/**
 * 生成模拟语料：把 content.ts 里的内容落成各种真实文件。
 *
 * 为什么要"真生成"而不是在仓库里直接放二进制文件：
 * 二进制文件在 Git 里既看不清也改不动，评审时只能看到一片乱码。
 * 由脚本生成，内容就以可读的 TypeScript 存在，随时能改能查。
 *
 * 用法：vpx ./scripts/generate-fixtures.ts
 */
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

import ExcelJS from "exceljs";
import PptxGenJS from "pptxgenjs";
import { PDFDocument } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";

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
  type Slide,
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
  await track("annual-report.pptx", await buildPptx());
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

// ---------------------------------------------------------------------------
// Office / OpenDocument
// ---------------------------------------------------------------------------

/**
 * 用 officeparser 产出 docx / odt / epub。
 *
 * 这里的关键做法是"先解析成 Markdown，再转成目标格式"，
 * 而不是手搓一个 AST 对象喂给生成器。
 *
 * 早先试过手搓 AST，结果编译器要求提供 attachments、warnings、to 等字段——
 * OfficeParserAST 不是一个普通的数据结构，它带着转换方法。
 * 手写它等于复刻库的内部结构，库一升级就崩。
 * 走 parseOffice → ast.to(dest) 这条正路，既短又不会被内部类型变化牵连。
 */
async function buildOffice(sections: Section[], destination: "docx" | "odt" | "epub") {
  const markdown = sections
    .flatMap((section) => [
      `# ${section.heading}`,
      "",
      ...section.paragraphs.flatMap((paragraph) => [paragraph, ""]),
    ])
    .join("\n");

  const { parseOffice } = await import("officeparser");

  // 指定 fileType: "md"，避免解析器去猜内容格式
  const ast = await parseOffice(Buffer.from(markdown), { fileType: "md" });
  const result = await ast.to(destination);
  const value = result.value;

  return typeof value === "string" ? value : Buffer.from(value);
}

// ---------------------------------------------------------------------------
// 演示文稿
// ---------------------------------------------------------------------------

/** 只声明真正用到的 pptxgenjs 能力，够用即可，不照抄它的全部类型。 */
interface PptxSlide {
  addText(
    text: string | Array<{ text: string; options?: Record<string, unknown> }>,
    options: Record<string, unknown>,
  ): void;
}

interface PptxDeck {
  layout: string;
  addSlide(): PptxSlide;
  write(options: { outputType: "base64" }): Promise<string>;
}

/** PPTX 用 pptxgenjs 生成：officeparser 的生成器不支持 pptx 输出。 */
async function buildPptx(): Promise<Buffer> {
  // pptxgenjs 的声明文件是 UMD 风格（export as namespace），在 nodenext 下
  // TypeScript 会把它解析成命名空间类型，于是 new 报"不可构造"，
  // 但运行时它确实是构造函数。这里用最小接口断言，只声明真正用到的方法，
  // 而不是 any 一撒了之——那样后面写错属性名编译器也不会提醒。
  const deck = new (PptxGenJS as unknown as new () => PptxDeck)();
  deck.layout = "LAYOUT_16x9";

  for (const [index, slide] of DECK_SLIDES.entries()) {
    const page = deck.addSlide();
    page.addText(slide.title, {
      x: 0.5,
      y: 0.4,
      w: 9,
      h: 1,
      fontSize: 28,
      bold: true,
      color: "1F3864",
    });

    page.addText(
      slide.bullets.map((bullet) => ({ text: bullet, options: { bullet: true } })),
      {
        x: 0.8,
        y: 1.6,
        w: 8.4,
        h: 3.5,
        fontSize: 18,
        color: "333333",
        lineSpacing: 32,
      },
    );

    page.addText(`${index + 1} / ${DECK_SLIDES.length}`, {
      x: 8.4,
      y: 5,
      w: 1,
      h: 0.3,
      fontSize: 10,
      color: "999999",
    });
  }

  // pptxgenjs 返回 base64 字符串，必须按 base64 解码成二进制，否则文件打不开
  return Buffer.from(await deck.write({ outputType: "base64" }), "base64");
}

/**
 * RTF：手写而不是用 officeparser 生成。
 *
 * officeparser 能生成 RTF，但它自己的 RTF 解析器读回来是空节点——
 * 生成器和解析器在这条格式上不一致。手写一份最简 RTF 反而可靠，
 * 而且顺带说明一件事：RTF 的控制字其实很简单，不需要引入库。
 */
function buildRtf(sections: Section[]): string {
  // RTF 的 \uN? 用十进制 Unicode 码点表示非 ASCII 字符，问号是给老阅读器的占位符。
  // 用 Array.from 按码点遍历而不是 for...of 字符串：
  // 直接遍历字符串会把 emoji 这类代理对拆成两半，各自变成问号。
  const escape = (text: string) =>
    Array.from(text)
      .map((char) => {
        const code = char.codePointAt(0) ?? 0;
        if (code < 128) return char.replace(/[\\{}]/g, (m) => `\\${m}`);
        return `\\u${code}?`;
      })
      .join("");

  const body = sections
    .flatMap((section) => [
      `\\pard\\sa240\\b\\fs32 ${escape(section.heading)}\\b0\\par`,
      ...section.paragraphs.map((p) => `\\pard\\sa160\\fs22 ${escape(p)}\\par`),
    ])
    .join("\n");

  return `{\\rtf1\\ansi\\ansicpg936\\deff0{\\fonttbl{\\f0\\fnil\\fcharset134 SimSun;}}\\f0\n${body}\n}`;
}

/**
 * ODP：同样手写。
 *
 * ODP 本质是个 zip 包，里面 content.xml 描述了每页的文本框。
 * officeparser 的 ODP 生成器产出的文件它自己读不回来，所以这里手工拼一个最小可用的包。
 * 只写 mimetype、content.xml、META-INF/manifest.xml 三个必需条目。
 */
async function buildOdp(slides: Slide[]): Promise<Buffer> {
  const { zipSync, strToU8 } = await import("fflate");

  const escapeXml = (text: string) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const pages = slides
    .map(
      (slide) => `  <draw:page draw:name="page${slides.indexOf(slide) + 1}">
    <draw:frame draw:name="title" svg:width="20cm" svg:height="3cm" svg:x="1cm" svg:y="1cm">
      <draw:text-box><text:p text:style-name="Title">${escapeXml(slide.title)}</text:p></draw:text-box>
    </draw:frame>
    <draw:frame draw:name="body" svg:width="20cm" svg:height="9cm" svg:x="1cm" svg:y="4cm">
      <draw:text-box>${slide.bullets
        .map((bullet) => `<text:p text:style-name="Standard">${escapeXml(bullet)}</text:p>`)
        .join("")}</draw:text-box>
    </draw:frame>
  </draw:page>`,
    )
    .join("\n");

  const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"
  xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
  xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"
  office:version="1.2">
  <office:body>
    <office:presentation>
${pages}
    </office:presentation>
  </office:body>
</office:document-content>`;

  const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.presentation"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`;

  // mimetype 必须是 zip 里的第一个条目且不压缩，否则 office 软件认不出这是 ODP
  const zipped = zipSync(
    {
      mimetype: [strToU8("application/vnd.oasis.opendocument.presentation"), { level: 0 }],
      "content.xml": strToU8(contentXml),
      "META-INF/manifest.xml": strToU8(manifest),
    },
    { level: 6 },
  );

  return Buffer.from(zipped);
}

// Slide 类型由 content.ts 提供，用于 buildOdp 的参数标注
await main();
