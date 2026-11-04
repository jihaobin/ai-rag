# 回归用例索引

这里每条用例锁一个已经修好的 bug。文件名用 bug 的行为命名，不用编号，因为半年后读到 `pptx-one-slide-one-chunk` 比读到 `bug-1` 更容易判断新问题是不是同一条。

断言必须走公开入口 `ingest()`，不能直接调加载器或切分器内部函数。理由写在 `docs/plan-pluggable-rag.md` 的测试规则里：看得见的只有返回值、错误、可读回的状态、写进存储的效果。

样本文件一律现场构造，不读 `data/samples`。构造器在 `scripts/fixtures/builders.ts`，与 `content.ts` 的分工是：那边写内容，这边写内容怎么变成字节。`data/samples` 是 `vp run fixtures` 的生成物，不进版本库，读它等于让测试依赖"这台机器昨天跑过生成脚本"。

## 逐条对照

`docs/handoff.md` 第五节记了九个 bug。前六个在摄取模块，后三个在评测模块。

| bug | 症状                          | 用例文件                             | 断言什么                                               |
| --- | ----------------------------- | ------------------------------------ | ------------------------------------------------------ |
| 1   | 4 页 PPTX 切出 23 块          | `pptx-one-slide-one-chunk.test.ts`   | 三页得到三块，每块带着自己那页的标题，且不含别页的标题 |
| 2   | ODT 块里标题出现两次          | `office-heading-duplication.test.ts` | 块里没有连续两行同名标题                               |
| 3   | RTF 和 ODP 读不出正文         | `office-recall.test.ts`              | 两种格式都能读出正文，且块数等于章节数                 |
| 4   | ODP 的 `format` 被标成 `pptx` | `deck-format-label.test.ts`          | `metadata.format` 与 `IngestOutcome.format` 都是 `odp` |
| 5   | 超长 CSV 记录切碎后丢学号     | `long-record-identifier.test.ts`     | 切碎后每块都带学号，且每块都能独立读懂                 |
| 6   | `readBinary` 造成循环依赖     | 无文件                               | 结构性修复，没有行为可断言，见下                       |

`ingest` 的加载器是延迟 `import` 的，循环依赖不表现为运行时报错，而是表现为某个格式在特定 `import` 顺序下才崩。这类缺陷不产生调用方能观察的行为差异，写不出"删掉哪个功能它会红"的断言。

它的护栏是间接的：`loaders/binary.ts` 独立存在之后，任何加载器都可以从它取字节，不需要从 `office.ts` 借。

我原以为 `vp check` 能拦住循环依赖，实测不成立。造一对互相 `import` 的文件（`a.ts` 引 `b.ts` 的 `cycleB`，`b.ts` 引 `a.ts` 的 `usesB`），`vp check` 报 49 文件全绿。类型检查不查循环依赖，`import` 形成环在 TypeScript 里是合法的，只有运行时才可能出问题。所以这条目前没有自动护栏，只能靠读代码时看出来。要补的话得另加一条 `import` 图检查，不在这单元范围里。

## 后三个 bug 在 S8 覆盖

| bug | 症状                                | 为什么不在 S2                                                                    |
| --- | ----------------------------------- | -------------------------------------------------------------------------------- |
| 7   | RRF 平局靠插入顺序打破              | RRF 融合属于检索层。S8 的路由默认不用融合，但融合代码仍在，用例跟着检索一起进 S8 |
| 8   | `GoldEvidence` 缺 `slide` 字段      | 评测类型。S8 改评测脚本走真实代码时才动到                                        |
| 9   | embedding 蹭了对话网关的 `BASE_URL` | 环境变量配置，S8 打包与消费者文档时一起验                                        |

## 写用例时的两个坑

`tests/regression/` 不做特殊配置，`vite.config.ts` 的 `include` 是 `tests/**/*.test.ts`，放进去就会被跑。

`tempDir()` 和 `writeTree()` 已经在 `tests/helpers/` 里了，`onTestFinished` 只管当前用例，所以清理是自动的。不要在用例里自己 `rm`，中途失败时会漏掉。

构造器返回 `Buffer`，直接交给 `writeTree` 写盘即可，它认 `Uint8Array` 分支。`buildRtf` 返回字符串，走的也是同一个参数。
