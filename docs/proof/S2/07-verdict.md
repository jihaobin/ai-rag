# S2 验收：二进制构造器抽出，五条回归用例落地

日期：2026-11-04

S2 的目标是给已经修好的五个摄取 bug 补回归网，让它们再出现时测试会红。分工是计划定的：我写二进制构造器，你写断言。

两边都完成了。`vp test` 从 S1 结束时的 5 文件 12 条，变成 10 文件 18 条。新增的五条用例各做过退化验证，把对应的修复改坏，五条都红在对的断言上。

## 交付了什么

`scripts/fixtures/builders.ts` 是新增的。`buildPptx`、`buildOdp`、`buildRtf`、`buildOffice` 从 `scripts/generate-fixtures.ts` 搬了过来，生成脚本改为引用。

`tests/regression/` 下五个用例文件，加一份索引 `README.md`：

```
pptx-one-slide-one-chunk.test.ts
office-heading-duplication.test.ts
office-recall.test.ts
deck-format-label.test.ts
long-record-identifier.test.ts
```

## 为什么抽这四个构造器

`buildPptx`、`buildOdp`、`buildRtf` 是手写字节，`buildOffice` 是 officeparser 的一次转换调用。它们之前都住在生成脚本里，而生成脚本第一句就是 `rm -rf data/samples`。

回归用例不能读 `data/samples`：那是 `vp run fixtures` 的生成物，进了 `.gitignore`，读它等于让测试依赖"这台机器跑过生成脚本"。用例要自己造样本，就必须能 `import` 这些函数。搬出来是这一步的全部理由。

`buildWorkbook`、`buildPdf`、`toCsv`、`toTsv` 留在原处。前两个用 exceljs 和 pdf-lib，五条用例都用不到；后两个是几行的字符串拼接，搬走只会让生成脚本多一次跳转。生成脚本净减 190 行。

## 判据是 chunk-inventory，不是字节

计划写的是"生成结果必须逐字节不变，`chunk-inventory` 的 diff 是判据"。这两句在这里冲突，按实测取了后一句。

`student-handbook.pdf` 由 pdf-lib 生成，同一份代码连跑两次字节就不同：

```
old code run1 7297a1c99e687f2f14110e17b2f6444e765bef8f2522487cf0251954987a2c67
old code run2 73b8a2ac1834790d587cbb165fa84b58ef7c2f004fb8688f40c3300f796c623e
identical false
```

两次跑的都是未改动的 `HEAD` 版本，中间没有代码变化。所以"逐字节不变"对 PDF 不成立，对 office 容器也不成立：`docProps/core.xml`、`meta.xml`、`content.opf` 里写着生成时间。把它们算作差异，等于要求一个不可能的判据。

能成立的两层判据都跑了。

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

## 抽出过程中改坏过一次

写 `buildOdp` 时把 `xmlns:svg` 的值抄错了，写成 `.../xmlns:svg:1.0`，原本是 `.../xmlns:svg-compatible:1.0`，少了 11 个字符。

`chunk-inventory` 照样全等，因为 ODP 加载器读的是 `text:p` 里的文字，命名空间对不对不影响文本抽取。是逐条目比 zip 的那一层抓出来的，`content.xml` 差了 11 字节。

两层判据都得跑：只跑 `chunk-inventory`，这个错误会静默通过；只比字节，PDF 每次都会假红。

## 五条用例的退化验证

每条都实际改坏对应修复，看它红在哪一句。原始输出见 `08-degradation.md`，这里只记结果。

| bug | 用例文件                     | 怎么改坏                 | 红在哪                        |
| --- | ---------------------------- | ------------------------ | ----------------------------- |
| 1   | `pptx-one-slide-one-chunk`   | 去掉按页归组             | 块数 3 变 12                  |
| 1   | 同上                         | `metadata.slide` 写死 0  | `expected +0 to be 3`         |
| 2   | `office-heading-duplication` | 去掉 `dedupeHeading`     | 正文含标题行                  |
| 2   | 同上                         | ODT 边界改 `page`        | 块数 3 变 1                   |
| 3   | `office-recall`              | RTF 加载器返回空         | `ok` 变 false                 |
| 3   | 同上                         | ODP 加载器返回空         | `ok` 变 false                 |
| 4   | `deck-format-label`          | 格式名硬编码 `pptx`      | `expected 'pptx' to be 'odp'` |
| 5   | `long-record-identifier`     | 只查 metadata 不回退正文 | 切碎后丢学号                  |

bug 1 和 bug 2 各做了两次，因为只做一次会漏掉一类坏法。bug 2 的第二种坏法如果没写块数断言，`for` 循环只跑一次，测试会假绿。

bug 3 分了两次做，每次只改一个格式。确认两个方向都对：RTF 坏时只有 RTF 那条红，ODP 坏时只有 ODP 那条红。两条测试各自盯着自己的格式，没有互相掩护。

## bug 6 没有用例

`readBinary` 的循环依赖是结构性修复，不产生调用方能观察的行为差异，写不出"删掉哪个功能它会红"的断言。

我原本以为 `vp check` 能拦住循环依赖，实测不成立：造一对互相 `import` 的文件，`vp check` 报 52 文件全绿。TypeScript 的 `import` 成环是合法的，只有运行时才可能出问题。所以这一条目前没有自动护栏，要补得另做一条 import 图检查，不在这单元范围内。

## 中途遇到的一个环境问题

`node_modules/.pnpm` 里堆了三个 `vite-plus` 和两份 `vitest`，是历史上几次安装留下的残留。三份 `vite-plus` 链到了两份不同的 `vitest`，测试文件里的 `describe` 和运行器记录的"当前测试"落在两份不同的实例上。

症状是两个看起来毫不相关的错：

```
TypeError: Cannot read properties of undefined (reading 'config')     // 报在 describe 那一行
Error: Hook onTestFinished() can only be called inside a test          // 报在 tempDir 那一行
```

`vp install` 只补缺的，不删旧的，跑一次仍然说 `Already up to date`。只能用删掉 `node_modules` 重装的办法。

这件事值得记下来，因为它看起来像测试写错了，实际上和测试无关。判断方法：

```
dir /b node_modules\.pnpm | findstr vitest@5
```

出现两行 `vitest@5.0.5_*` 就是这个问题。

## 现在的红绿灯

`vp test`：10 文件 18 条全绿。
`vp check`：78 文件格式正确，52 文件无 lint 与类型错误。

## 计划里写错的两处，已按实测改掉

一是"生成结果必须逐字节不变"。PDF 与 office 容器都不满足，判据换成 chunk-inventory 全等加 zip 逐条目比。

二是 `tests/regression/README.md` 里我原先写 bug 6"靠 `vp check` 的类型检查守"，实测错误，已改成如实写明没有护栏。

## 这没证明什么

- 五条用例覆盖的是五个已修 bug，不是摄取模块的全部行为。`chunkers/prose.ts` 和 `chunkers/code.ts` 仍然一条用例都没有。
- 退化验证是靠手工改源码做的，没有脚本自动化。以后要重跑这套验证，得照 `08-degradation.md` 再手工改一遍。
- `data/samples` 在 Linux 上仍然无法重新生成（PDF 需要 Windows 或 macOS 的中文字体）。五条回归用例都自造样本，所以不受这条影响，但语料生成本身在 CI 里依然无人验证。
