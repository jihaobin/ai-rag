# S2 验收（施工中）：二进制构造器抽出，回归用例待写

日期：2026-11-04

S2 分两半。我这一半是把 `buildPptx`、`buildOdt`、`buildRtf`、`buildOdp` 从 `scripts/generate-fixtures.ts` 搬进 `scripts/fixtures/builders.ts`，让 `tests/regression/` 能在临时目录里现场造文件。你那一半是五个回归用例文件，按 `tests/regression/README.md` 逐条写。

构造器这一半已经完成并取证。回归用例还没写，所以进度表里 S2 那一行先不勾。

## 为什么抽这四个

`buildPptx`、`buildOdp`、`buildRtf` 是手写字节，`buildOffice` 是 officeparser 的一次转换调用。它们之前都住在生成脚本里，而生成脚本第一句就是 `rm -rf data/samples`。

回归用例不能读 `data/samples`：那是 `vp run fixtures` 的生成物，进了 `.gitignore`，读它等于让测试依赖"这台机器跑过生成脚本"。所以用例必须自己造样本，就必须能 `import` 这些函数。搬出来是这一步的全部理由。

`buildWorkbook`、`buildPdf`、`toCsv`、`toTsv` 留在原处。前两个用 exceljs 和 pdf-lib，S2 的五个用例都用不到；后两个是几行的字符串拼接，搬走只会让生成脚本多一次跳转。

## 判据是 chunk-inventory，不是字节

计划写的是"生成结果必须逐字节不变，`chunk-inventory` 的 diff 是判据"。这两句在这里冲突，按实测取了后一句。

`student-handbook.pdf` 由 pdf-lib 生成，同一份代码连跑两次字节就不同：

```
old code run1 7297a1c99e687f2f14110e17b2f6444e765bef8f2522487cf0251954987a2c67
old code run2 73b8a2ac1834790d587cbb165fa84b58ef7c2f004fb8688f40c3300f796c623e
identical false
```

两次跑的都是未改动的 `HEAD` 版本，中间没有代码变化。所以"逐字节不变"这条对 PDF 不成立，对 office 容器也不成立：`docProps/core.xml`、`meta.xml`、`content.opf` 里写着生成时间。把它们算作差异，等于要求一个不可能的判据。

能成立的两层判据都跑了，结果如下。

### 一层：zip 容器逐条目比

时间戳归一化之后，六个 office / ODF 容器的每个条目都逐字节相同，`annual-report.odp` 连字节都相同（手写 zip，`fflate` 的压缩是确定的）。

```
SAME annual-report.odp
TIME annual-report.pptx 只有生成时间戳不同
TIME library-guide.epub 只有生成时间戳不同
TIME student-handbook.docx 只有生成时间戳不同
TIME students.xlsx 只有生成时间戳不同
TIME teacher-notes.odt 只有生成时间戳不同
SAME api-doc.md
SAME audit-events.jsonl
SAME courses.json
SAME courses.tsv
SAME empty.txt
SAME lab-safety.rtf
SAME notice.html
SAME server.log
SAME src/csv-parser.ts
SAME src/grade-calc.ts
SAME students.csv
SAME system-config.json
SAME unsupported.png

字节相同 13，仅时间戳 6，zip 内容差异 0，PDF 1，其他差异 0
```

### 二层：chunk-inventory 全等

这一层是计划指定的判据，也是真正重要的那个：摄取出来的 90 个块，块的顺序、metadata 键、正文哈希逐行相同。

```
inventory A vs inventory B: 91 行 vs 91 行，差异 0 行
inventory A vs baseline: 91 行 vs 91 行，差异 0 行
```

A 是改动前的生成器产出的语料跑出来的，B 是改动后的，第三列是入库的 `docs/baseline/chunk-inventory.txt`。三者逐行相同。

这意味着重构确实没碰行为：PDF 字节虽然每次不同，解析出来的文字、页数、切出来的块都没有变。

## 中途改坏过一次，记下来

抽出 `buildOdp` 时把 `xmlns:svg` 的值抄错了，写成了 `.../xmlns:svg:1.0`，原本是 `.../xmlns:svg-compatible:1.0`。少了 11 个字符。

`chunk-inventory` 照样全等——ODP 的加载器读的是 `text:p` 里的文字，命名空间对不对不影响文本抽取。是逐条目比 zip 的那一层抓出来的，`content.xml` 差了 11 字节。

这件事说明两层判据都得跑：只跑 `chunk-inventory`，这个错误会静默通过；只比字节，PDF 每次都会假红。也说明"生成器改坏了"和"生成器行为变了"不是一回事，ODP 的命名空间写错是前者，语料文件本身已经受损，只是这条语料路径上恰好没表现出来。

## 现在的红绿灯

`vp check`：72 文件格式正确，47 文件无类型错误。
`vp test`：5 文件、12 条用例全绿。用例数和 S1 结束时一样，因为回归用例还没写。

## 还没做

五个回归用例文件，以及勾掉进度表 S2 那一行。它们要等用例写完、跑绿、并且各有一条"删掉修复就变红"的验证才算完。
