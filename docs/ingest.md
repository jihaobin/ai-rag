# 文档摄取模块（`src/ingest`）

把任意格式的文件变成可检索的文本块。调用方只需要一个函数，格式差异全部在内部吸收。

```ts
import { ingest } from "./src/ingest/index.ts";

const result = await ingest({ kind: "path", path: "./data/samples/students.csv" });
// result.ok === true 时，result.value.chunks 是标准 Document[]
```

## 三个入口

| 函数                             | 用途                                                 |
| -------------------------------- | ---------------------------------------------------- |
| `ingest(source, options?)`       | 单文件。失败返回 `ok: false`，不抛异常               |
| `ingestDirectory(dir, options?)` | 批量。限并发、单文件失败不影响其他、跳过不支持的格式 |
| `supportedExtensions()`          | 支持的扩展名清单，做上传校验时直接用                 |

`source` 有两种形态：磁盘路径 `{ kind: "path", path }`，或上传的 Blob `{ kind: "blob", blob, displayName }`。

## 跑一遍看效果

```bash
vpx ./scripts/generate-fixtures.ts   # 生成模拟语料到 data/samples
vpx ./examples/01-ingest-directory.ts   # 整个目录批量摄取
vpx ./examples/02-ingest-upload.ts      # 上传场景（Blob）
vpx ./examples/03-inspect-chunks.ts     # 摊开看每种格式切成了什么样
```

## 模拟语料

`data/samples` 由 `scripts/generate-fixtures.ts` 生成，覆盖 16 种格式：

| 类别       | 文件                                                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 表格记录   | `students.csv`、`courses.tsv`、`students.xlsx`（两个工作表 + 空列）、`courses.json`、`system-config.json`（深层嵌套）、`audit-events.jsonl` |
| 长文       | `student-handbook.pdf`（3 页）、`student-handbook.docx`、`teacher-notes.odt`、`lab-safety.rtf`、`library-guide.epub`、`server.log`          |
| 结构化文本 | `api-doc.md`、`notice.html`                                                                                                                 |
| 演示       | `annual-report.pptx`、`annual-report.odp`                                                                                                   |
| 源码       | `src/grade-calc.ts`、`src/csv-parser.ts`                                                                                                    |
| 边界情况   | `empty.txt`（空文件，预期失败）、`unsupported.png`（不支持的格式，批量时静默跳过）                                                          |

内容是互相呼应的同一套业务数据（学生、课程、手册、源码），方便演示跨格式召回。

语料内容写在 `scripts/fixtures/content.ts` 里，是纯 TypeScript。想换一套数据只改那个文件，落盘逻辑不用动。`data/samples` 不进格式化流程（见 `vite.config.ts` 的 `ignorePatterns`）。

## 加一种新格式

只改 `src/ingest/registry.ts` 一处。例如支持 `.yaml`：

```ts
{
  extensions: [".yaml", ".yml"],
  kind: "record",              // 决定怎么切
  load: async (source) => {    // 决定怎么读
    const text = await readText(source);
    return [/* Document[] */];
  },
},
```

切分、入口、批量调度都不用改。`kind` 只有五种，代表内容形态而不是文件格式：

| `kind`   | 含义                         | 切法                         |
| -------- | ---------------------------- | ---------------------------- |
| `record` | 一行/一个对象 = 一个完整事实 | 不切，不重叠                 |
| `prose`  | 连续叙述的正文               | 按页/章分开，再按长度切      |
| `markup` | 自带标题层级                 | 先按标题切节，节内再按长度切 |
| `code`   | 源码                         | 沿函数/类边界切              |
| `unit`   | 加载器已按自然边界分好       | 原样通过                     |

## 两个必须知道的实现细节

**加载器是延迟 import 的。** `pdf-parse`、`mammoth`、`exceljs`、`officeparser` 都只在真正遇到对应文件时才加载。这不只是性能考虑——缺少可选依赖时，顶层 import 会让整个模块崩掉，延迟加载把它降级成"这一类文件报错"。

**失败是返回值，不是异常。** `IngestResult` 是 `ok: true | false` 的联合类型。批量处理时单个文件失败只记录路径和原因，不中断整批。

## 已知的格式能力边界

- **扫描版 PDF 读不出文字**，它是图片，需要先过 OCR，不在纯文本管线范围内。
- **`officeparser` 的 `splitBy` 只保证"块不跨边界"，不等于"一段一块"**。4 页的 PPTX 用它切会出 23 块。所以 `loaders/office.ts` 和 `loaders/pptx.ts` 拿到碎片后自己按页码/标题归组。
- **RTF 和 ODP 用 `officeparser` 自己生成的文件，它自己解析不回来**（返回空节点）。语料脚本里这两种格式改成了手写。
