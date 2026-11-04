# 切分与定位 metadata

## 用户看到什么

不同形态的文档切法不同，但每块都必须能被"指回原始位置"：
`source` / `page` / `slide` / `row` / `sheet` / `path` / `heading`。
检索命中后要用这些字段做引用，评测也靠它们判断命中。

## Sub-features

- 五种形态分派：`record` / `prose` / `markup` / `code` / `unit`。
- `record`：一行一块，绝不跨行合并；超长行切碎后复制标识前缀。
- `markup`：先按标题切节，每块开头重复本节标题。
- `unit`：加载器已按自然边界（页/幻灯片/邮件）切好，切分阶段原样返回。
- `prose`：按长度切，带 overlap。
- 统一盖章 `format` 与 `kind`。

## How to get to it (user POV)

用户不直接调用切分——它是摄取的内部一步。但结果完全体现在块的 `pageContent` 与 `metadata` 里。

## Driving it with vpx

```powershell
vpx ./examples/03-inspect-chunks.ts
```

它会按格式逐个打印 `形态=xxx 块数=n` 和前几块的 metadata + 正文，
是判断"切得对不对"最快的入口。

性质层面的穷举验证用另一支技能：

```powershell
vpx ./scripts/verify/chunk-invariants.ts
```

## 什么状态算它真的工作

| 格式                    | 形态   | 块数（实测） | 必须有的 metadata                      |
| ----------------------- | ------ | ------------ | -------------------------------------- |
| `students.csv`          | record | 12           | `row`, `columns`                       |
| `students.xlsx`         | record | 14           | `sheet`, `row`                         |
| `courses.tsv`           | record | 5            | `row`, `columns`                       |
| `courses.json`          | record | 3            | `path`, `record`                       |
| `system-config.json`    | record | 16           | `path`                                 |
| `audit-events.jsonl`    | record | 3            | `path`, `record`                       |
| `annual-report.pptx`    | unit   | 4            | `slide`, `slides`                      |
| `annual-report.odp`     | unit   | 4            | `slide`, `slides`                      |
| `teacher-notes.odt`     | unit   | 2            | `heading`（无 sheet — ODT 没有表概念） |
| `student-handbook.pdf`  | prose  | 3            | `page`, `totalPages`                   |
| `student-handbook.docx` | prose  | 2            | `loc`                                  |
| `library-guide.epub`    | prose  | 3            | `heading`                              |
| `lab-safety.rtf`        | prose  | 2            | `heading`                              |
| `server.log`            | prose  | 2            | `loc`                                  |
| `notice.html`           | markup | 4            | `heading`, `title`                     |
| `api-doc.md`            | markup | 4            | `heading`                              |
| `csv-parser.ts`         | code   | 4            | `language`, `loc`                      |
| `grade-calc.ts`         | code   | 3            | `language`, `loc`                      |

## Gotchas

- **`unit` 形态不做二次切分。** 所以加载器必须自己保证块不超长。ODT 曾在这里踩坑：
  标题被 `officeparser` 写进正文，markup 切分器又加一次，出现"标题重复"。
  改成 `unit` 直接通过后修复——**不要"顺手"给 `unit` 加切分**，那会重演这个 bug。
- **PPTX/ODP 共用一个加载器，`format` 必须参数化。** 曾经硬编码成 `pptx`，
  正文全对但按 `format` 过滤会张冠李戴。
- **`row` 含表头偏移（+2）**，`slide` 是 1 基。断言时别用 0 基。
- **JSON/JSONL 的定位字段是 `path` 不是 `row`。** 标错时上界检查会报"找不到"——
  这正是那次真实标注错误的来源。
- Markdown 的 `#` 标题分节正常；reST 的下划线标题分节曾失效，
  **2026-11-03 已修**（见 `verify-chunk-invariants` 的修复记录）。
  判据是"正文最后一行非空"，因此 Markdown 的 `---` 水平分割线不会被误当成标题。
