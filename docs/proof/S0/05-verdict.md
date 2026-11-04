# S0 验收：红绿灯从不存在变成能跑、会红

日期：2026-11-04
采集命令与原始输出见本目录四个文件，这里只记录结论和证据。

## 交付了什么

`vp test` 现在有 5 个测试文件、12 条用例。`vp check` 全绿（66 文件格式，44 文件类型）。
`vpx ./scripts/verify/chunk-inventory.ts` 输出 91 行，最后一行是 `90`。

## 三件必须证明的事

### 1. 红灯真的会亮，而且亮在对的地方

不是"相信它会红"，是手动把行为改坏再看结果。两次退化实验，改的都是 `src/ingest/chunkers/markup.ts`，测完已还原（`git diff --stat src/` 为空）。

退化一，去掉子块的标题前缀（`withHeading` 直接返回 body）：

```
Test Files  2 failed | 3 passed (5)
     Tests  2 failed | 10 passed (12)
  FAIL  tests/smoke.test.ts > 摄取冒烟 > 两节 Markdown 经公开入口得到至少两块，且每块带着对应标题
  FAIL  tests/ingest/contract.test.ts > ingest 契约 > 两节都会被切开的 Markdown 里，一块不会同时带上两个标题
```

退化二，`splitSections` 不再分节，整篇算一节：

```
Test Files  2 failed | 3 passed (5)
     Tests  3 failed | 9 passed (12)
  FAIL  tests/smoke.test.ts > 摄取冒烟 > ...
  FAIL  tests/ingest/contract.test.ts > ingest 契约 > 两节都会被切开的 Markdown 里，一块不会同时带上两个标题
  FAIL  tests/ingest/contract.test.ts > ingest 契约 > maxChunksPerFile 只留下文档顺序里的前两节
```

退化二比退化一多红一条。原因是 `maxChunksPerFile` 那条断言的是"前两节的标题是谁"，不分成节之后这个前提消失。这说明它锁的不是"块数等于 2"这种表面数字。

### 2. 基线是可重复的，不是一次偶然

同一个命令连跑两次，输出文件的 sha256 完全相同，并且与入库的 `docs/baseline/chunk-inventory.txt` 一致。

```
run1=A7E8860AFEE81679C5E6379C122370E85201A35D860A363C0A55FA0FFFDECDCE
run2=A7E8860AFEE81679C5E6379C122370E85201A35D860A363C0A55FA0FFFDECDCE
baseline matches=True
```

这排除了两类会让人误判的漂移：并发 4 的完成顺序不同，以及 readdir 的返回顺序。

### 3. 覆盖率门槛是量出来的，不是拍的

第一次量出来 31.91%，那是因为 `coverage.include` 把 `src/ingest/loaders/**`（解析库的薄封装）和 `src/eval/**`（只被脚本驱动）都算了进去。按计划的范围收窄之后：

| 指标       | 实测   | 门槛 |
| ---------- | ------ | ---- |
| Statements | 77.02% | 77   |
| Branches   | 60.65% | 60   |
| Functions  | 70.00% | 70   |
| Lines      | 79.25% | 79   |

门槛一律向下取整。现在 `vp test --coverage` 退出 0，之后只升不降。

覆盖率偏低的两个文件是 `ingest/chunkers/code.ts`（16.66%）和 `prose.ts`（0%），因为 S0 还没有对应格式的用例。这是起点数字，不是目标。

## 计划里有三处写错，已按实测改掉

### `testTimeout` 的 30 秒，理由不是"解析慢"

计划原文说"PPTX、PDF、ODT 的解析在冷缓存下会超过默认 5 秒"。实测不成立：

| 文件                                                                     | 冷启动单文件摄取 |
| ------------------------------------------------------------------------ | ---------------- |
| `student-handbook.pdf`                                                   | 317 ms           |
| `annual-report.pptx`                                                     | 193 ms           |
| `student-handbook.docx`                                                  | 99 ms            |
| `teacher-notes.odt`                                                      | 14 ms            |
| 整目录 20 文件并发 4                                                     | 449 ms           |
| 整目录 20 文件并发 1，在 Vitest 里、清空 `node_modules/.vitest-cache` 后 | 1.87 s           |

解析本身离 5 秒差两个数量级。清空缓存后的**整个测试套件**也只要 1.31 秒。

贵的是首次 import 重型解析器，但同样只有几百毫秒：`exceljs` 353 ms、`pdf-parse` 155 ms、`officeparser` 122 ms、`mammoth` 88 ms。

那为什么还要设 30 秒？理由改成两条，都与"我们自己的代码慢"无关：

一是 CI。GitHub 的 `ubuntu-latest` 比这台机器慢，且 `setup-vp` 的依赖缓存在首次运行时是冷的，`vp install` 之后第一个测试文件的 import 成本要重新付一次。
二是给这条线留余量。30000 是一个"远超实测、又不至于让真挂住的测试永远不返回"的数字。按实测，超时值其实只需要 5000 就够了，30 秒是给 CI 的余量而不是给解析器的。

这个差异值得记住：**测试超时设大，通常不是因为被测代码慢，而是因为环境不可控。** 如果理由写错了，后面有人看到测试只跑 0.6 秒，会觉得 30 秒是随手拍的，然后把它改小，CI 上偶发失败又查不出来。

### 清单的排序键

计划只说"按相对路径与块序号排序"，没说为什么。实测补上了原因。

Windows 的 `readdir` 返回顺序里 `src` 这个目录夹在 `server.log` 和 `student-handbook.docx` 之间，因为目录和文件分开排。Linux 的 ext4 返回哈希序。两个平台产出的行顺序不同，基线文件就会产生一批纯排序的假 diff。

排序键选"相对路径 + 块序号"而不是"正文哈希"，是因为两个文件里可能出现一模一样的块（比如两处相同的模板文字）。只按哈希排，这两行无法区分先后，排序不稳定。加上路径和序号，每一行的位置唯一。

### 覆盖率排除 `src/index.ts` 的真实理由

计划里只说"含顶层 await 的脚本会把数字拖偏"。真正的后果更严重：那个脚本会去连 `127.0.0.1:1234` 和 `127.0.0.1:3425` 两个服务，还读一个 `.docx`。把它算进覆盖率，覆盖率的数字就变成"这台机器上这两个服务在不在"的函数。改它一行会让数字大幅跳动，而那个跳动跟这个库的质量没有任何关系。

## 顺带修掉的两件事

`vp install` 之前以退出码 1 结束。`officeparser` 拖了一个 `tesseract.js`，它的 postinstall 要下载语言包，pnpm 12 遇到未批准的构建脚本就报 `ERR_PNPM_IGNORED_BUILDS`。现在 `pnpm-workspace.yaml` 里显式写了 `tesseract.js: false`。CI 若不修这一条，`setup-vp` 的第一步就会失败。

`data/samples` 之前是可提交状态。它是生成物，源头是 `scripts/fixtures/content.ts`，入库等于同时维护两份真相。已加进 `.gitignore`。

## 这没证明什么

- 只有 12 条用例。`chunkers/code.ts` 和 `prose.ts` 没有一条，`records.ts` 只覆盖了不切分的主路径。
- `chunk-inventory` 是快照对比，不是不变量。它告诉你"切分结果变了"，不告诉你"变坏了"。真正的不变量在 `scripts/verify/chunk-invariants.ts`，那是另一个脚本，不在 `vp test` 的门禁里。
- CI 从来没有真正跑过。这份 `ci.yml` 是我写的，第一次推上去才是它第一次被执行。
- `data/samples` 在 Linux 上无法重新生成（PDF 生成器需要一个 Windows 或 macOS 的中文字体路径）。所以 CI 不重建语料，测试也一律不读它。这是有意的取舍，代价是"语料本身是否还能生成"这件事在 CI 里无人验证。
