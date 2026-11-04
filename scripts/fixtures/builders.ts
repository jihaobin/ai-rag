/**
 * 二进制样本文件构造器。
 *
 * 与 `content.ts` 的分工：那边写"要什么内容"，这里只管"内容怎么变成字节"。
 * 拆成独立文件的理由不是整齐，是测试要能直接 import 这些函数，在临时目录里
 * 现场造一个小文件，而不是去读 `data/samples`——那是生成物，不进版本库。
 *
 * 四个构造函数各记着一条踩过的坑，注释留在函数边上，别删：
 * 这些坑不是格式常识，是这几个库的具体行为。
 */
import PptxGenJS from "pptxgenjs";
import { zipSync, strToU8 } from "fflate";

import type { Section, Slide } from "./content.ts";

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
export async function buildPptx(slides: Slide[]): Promise<Buffer> {
  // pptxgenjs 的声明文件是 UMD 风格（export as namespace），在 nodenext 下
  // TypeScript 会把它解析成命名空间类型，于是 new 报"不可构造"，
  // 但运行时它确实是构造函数。这里用最小接口断言，只声明真正用到的方法，
  // 而不是 any 一撒了之——那样后面写错属性名编译器也不会提醒。
  const deck = new (PptxGenJS as unknown as new () => PptxDeck)();
  deck.layout = "LAYOUT_16x9";

  for (const [index, slide] of slides.entries()) {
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

    page.addText(`${index + 1} / ${slides.length}`, {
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
 * ODP：手写而不是用 officeparser 生成。
 *
 * ODP 本质是个 zip 包，里面 content.xml 描述了每页的文本框。
 * officeparser 的 ODP 生成器产出的文件它自己读不回来，所以这里手工拼一个最小可用的包。
 * 只写 mimetype、content.xml、META-INF/manifest.xml 三个必需条目。
 */
export async function buildOdp(slides: Slide[]): Promise<Buffer> {
  const escapeXml = (text: string) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const pages = slides
    .map(
      (slide, index) => `  <draw:page draw:name="page${index + 1}">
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

// ---------------------------------------------------------------------------
// RTF
// ---------------------------------------------------------------------------

/**
 * RTF：手写而不是用 officeparser 生成。
 *
 * officeparser 能生成 RTF，但它自己的 RTF 解析器读回来是空节点——
 * 生成器和解析器在这条格式上不一致。手写一份最简 RTF 反而可靠，
 * 而且顺带说明一件事：RTF 的控制字其实很简单，不需要引入库。
 */
export function buildRtf(sections: Section[]): string {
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
export async function buildOffice(
  sections: Section[],
  destination: "docx" | "odt" | "epub",
): Promise<Buffer> {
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

  // 统一成 Buffer：docx/odt 返回字符串，epub 返回 Uint8Array，调用方不该关心这个差别
  return Buffer.from(result.value);
}
