# 可插拔 RAG 模块的实施计划

把 `ai-rag` 做成别的项目能直接 import 的检索层库。四条目标，自动摄取多数格式，换 embedder 自动重建索引，文件增删改自动增量同步，随时更换向量库。

这份文档同时是执行手册和学习路线。每一轮开工先读它，收工前更新下面的进度表。

## 怎么用这份文档

新开对话时，第一句话引用 `docs/plan-pluggable-rag.md` 和 `docs/handoff.md`，再说"从进度表的第一个未完成单元继续"。`AGENTS.md` 已经指向这两个文件，所以即便不引用，agent 也会自己读。

一个单元收工必须做三件事。勾掉进度表里那一行。把该单元的测试和命令输出存进 `docs/proof/<单元>/`。写三句话讲清这个单元的设计，存进 `learning/<单元>.md`，这个目录不进版本库。

没做第第三件事就不要勾。那是"能讲清"和"照着写完"的分界线。

## 进度表

- [x] S0 测试地基，我写，见下
- [x] S1 三条预判与 eval 对照，你写，不碰代码
- [x] S2 回归用例，你写断言，我写二进制构造器
- [ ] S3 讲通现有 ingest 四问，你答，不碰代码
- [ ] S4 端口类型与失败契约，你写，我审
- [ ] S5 内存向量库，配对写
- [ ] S6 内容寻址块 id 与纯函数差分，你独立写
- [ ] S7 sync 写顺序与失败语义，你写，我写 SQLite
- [ ] S8 检索路由与门面，你写，我写打包

## 现状（2026-11-04 核对，S2 完成后）

`vp test` 有 10 个测试文件、18 条用例，全绿；`vp test --coverage` 退出 0。
`vp check` 全绿（78 文件格式，52 文件类型检查）。摄取仍是 90 块。

`tests/regression/` 有五个文件，锁住 `docs/handoff.md` 第五节的前五个 bug，各做过退化验证（见 `docs/proof/S2/08-degradation.md`）。第六个 bug 是结构性修复，没有行为可断言。

`git` 已有提交，仍无远程。学习过程需要的"能回退、能对比"已经具备。

embedding 服务在 `127.0.0.1:1234`，对话网关在 `127.0.0.1:3425`，两者独立，`.env.local` 里用 `EMBEDDING_*` 与 `BASE_URL`/`API_KEY` 两组变量。`docs/baseline/eval.txt` 是带向量那一路的实测基线，与 `docs/proof/S1/01-eval-baseline.txt` 的复跑结果逐位一致。

embedding 服务只挂着两个模型：`text-embedding-qwen3-embedding-4b`（2560 维）与 `text-embedding-nomic-embed-text-v1.5`（768 维）。没有 1536 维的模型，S1 的第三问已按这两个模型实测（见 `docs/proof/S1/07-verdict.md`）。

## 硬约束

`src/index.ts` 是用户自己的试验脚本，任何单元都不改它。覆盖率统计也要把它排除：它会真去连上面两个服务并读一个 `.docx`，算进来等于让覆盖率数字依赖这两个服务在不在。

新增依赖用 `vp add`，不用 npm。`vp test` 用的 Vitest 由 Vite+ 内置，版本是 5.0.5，所以覆盖率提供者必须钉 `@vitest/coverage-v8@5.0.5`，装 5.1.0 会版本错配。

每个单元结束时 `vp check` 与 `vp test` 都要绿。

## 分工原则

按"面试官会不会追问"切，不按"难不难"切。

我全写你只读。工具链配置、CI、覆盖率门槛、二进制文件构造器、SQLite 适配器的 API 样板、打包 exports 与 peer dependencies。这些查文档就能写，问了也不加分。

你写我看。端口类型定义、块身份的内容寻址、增量差分纯函数、sync 的写顺序与失败语义、检索路由与门面。这五样是面试会追到第三次反问的地方。我提问，不写第一版，不给改好的代码。

一起写。内存向量库、SQLite 契约对齐、`createRag` 组合。你先写，卡住我接一段，接完你复述这段在做什么。

我写你审。打包收尾、消费者文档、README。你审接口对使用方是否友好。

我写的每一段配一句"为什么这么写，换个写法会坏在哪"，你有一轮反问。凡是我写过的东西，面试前你要能讲清它的接口形状和失败行为，讲不清就重写或从面试稿里删掉。

## 测试规则

这些规则不是建议，每个单元验收时逐条对照。

行为在同一个提交里带测试。改了行为没有对应测试，这个单元不算过。

测试断言调用方能观察的东西，即返回值、错误、可读回的状态、写进存储的效果。不断言私有函数和内部调用顺序。

每条测试要能说出"删掉哪个功能它会红"。说不出来的测试是注释。

`vp test` 在单元收工时必须绿。红着进下一个单元等于放弃回归网。

测试不联网。向量一律用 `hashEmbedder`，所以 `vp test` 不依赖 LM Studio。

涉及时间的断言用固定的时钟 helper，两次 `Date.now()` 是两个不同的数字。

`data/samples` 是生成物，不进版本库。测试要断言结构时，用 `scripts/fixtures/builders.ts` 在临时目录里现场构造文件，不读语料目录。

护栏套件自带自检用例。适配器契约和同步差分各有一个故意写坏的实现，用来证明套件真会红。仓库已有的 `scripts/verify/chunk-invariants-selftest.ts` 是同一个思路。

## 单元

### S0 测试地基

我写。一次提交，让红绿灯从"不存在"变成"能跑、会红"。

文件是 `vite.config.ts` 的 `test` 块、`tests/helpers/temp.ts`、`tests/helpers/write.ts`、`tests/helpers/clock.ts`、`tests/ingest/contract.test.ts`、`tests/smoke.test.ts`、`scripts/verify/chunk-inventory.ts`、`docs/baseline/chunk-inventory.txt`、`.github/workflows/ci.yml`、`.gitignore` 增补。

`test` 块的关键三项。`include` 指向 `tests/**/*.test.ts`。`testTimeout` 与 `hookTimeout` 都是 30000，理由是给 CI 留余量，不是解析慢（实测见 `docs/proof/S0/05-verdict.md`，整目录 20 文件在 Vitest 里只要 1.87 秒）。`coverage.include` 是 `src/**`，`exclude` 里放 `src/index.ts`、`src/eval/**`、`src/ingest/loaders/**`。

`chunk-inventory.ts` 是行为基线。它摄取 `data/samples`，按相对路径与块序号排序，每行输出 `相对路径 序号 排序后的metadata键 sha1(正文)`，最后一行输出块数。路径是相对语料根的，所以仓库换目录不会让基线漂移。

验收命令是 `vp test` 打印 5 个测试文件全绿，以及 `vpx ./scripts/verify/chunk-inventory.ts` 输出 91 行（90 行块 + 1 行总数）。

这一单元你不需要读代码，但有三问要能答。为什么测试超时设 30 秒。为什么块清单每一行都要排序。为什么覆盖率排除 `src/index.ts`。

### S1 三条预判

你写，不碰代码。

写下三句话，不查资料。同一份语料上 BM25、纯向量、等权 RRF 三路的 MRR 排序是什么。用户粘贴 `20260005` 问成绩该走词法还是向量。把 embedding 从 2560 维换成 1536 维，检索分数会整体上升、下降还是说不准。

然后跑 `vp run eval` 记下四行指标，读 `docs/handoff.md` 第四节，回到三句话逐句标对错。错的写一句错在哪。

存进 `learning/s1.md`。这一单元买的是一次体验，你的直觉被自己的数据推翻。

第三问牵到维度和归一化，也牵到"换模型要重嵌全部向量"这个工程后果。想清楚它，S4 与 S7 的维度校验就有落脚点。

### S2 回归用例

你写断言，我写构造器。

我把 `scripts/generate-fixtures.ts` 里的 `buildPptx`、`buildOdt`、`buildRtf`、`buildOdp` 抽到 `scripts/fixtures/builders.ts`，语料生成器改为引用它。生成结果必须逐字节不变，`chunk-inventory` 的 diff 是判据。

你写五个文件，对应 `docs/handoff.md` 第五节的前六个 bug。`tests/regression/pptx-one-slide-one-chunk.test.ts` 断言三页 PPTX 得到三块且每块带自己的页标题。`office-heading-duplication.test.ts` 断言 ODT 块里没有连续两行同名标题。`office-recall.test.ts` 断言 RTF 与 ODP 都能读出正文。`deck-format-label.test.ts` 断言 ODP 的 `metadata.format` 是 `odp`。`long-record-identifier.test.ts` 断言超长 CSV 记录切碎后每块都带学号。

剩下三个 bug 在 S8 覆盖，`tests/regression/README.md` 逐条写明哪个单元测、哪个结构性无行为可断言。

### S3 讲通现有代码

你答，不碰代码。

四问。为什么按内容形态分类而不是按扩展名，`loaders/pptx.ts` 只有六十行是这个决定的什么结果。为什么 `markup` 每个子块都要重复本节标题。为什么记录类的标识前缀要同时查 metadata 和正文。为什么 `IngestResult` 是返回值而不是抛异常。

答案都在注释里，所以考法是追问。"一份 PDF 只有一页但超过两万字会怎样"、"CSV 的学号列名是英文 `student_id` 会怎样"、"把 `IngestResult` 改成抛异常，`ingestDirectory` 的并发闸门会怎么变"。答不上就回代码。

### S4 端口

你写。产出是类型，不是实现。

`src/core/ports.ts` 定义 `VectorStore` 与 `Embedder`。`Embedder` 带 `id` 与 `fingerprint`，`fingerprint` 是 `{ provider, model, revision?, dimensions? }` 且有稳定的字符串形式。`VectorStore` 的方法围绕读、写、状态、扫描展开，`scan` 返回异步可迭代而不是数组。

接口有多少方法、哪几个能合并、`scan` 为什么不返回数组，这些由你自己定，我只在你写完后追问。方法数量不是重点，重点是每个方法都有一个说不清就会被问住的理由。

同时写一个必须先失败的契约测试，放在 `tests/store/contract.ts`，导出 `describeStoreContract(name, factory)`。八条用例的内容见附录 A。

验收是 `vp test` 里契约套件因为"没有实现"而红，类型检查绿。红是对的状态，说明测试真的在测东西。

我只追问，不替你定接口。要问的是每个方法凭什么存在，`scan` 为什么不能返回数组。

### S5 内存向量库

配对。你按 S4 定下的接口写内存实现，卡住我接异步扫描那一块。

验收是八条契约用例全绿，且 `tests/store/contract-bites.test.ts` 用故意写坏的适配器证明套件会红。

这里有一件会被追问的事。内存实现的搜索是暴力遍历，为什么这样反而是对的起点，规模到什么量级之前它一直够用，超过之后该换什么。答不上来说明你没想过索引的作用。

### S6 块身份与差分

你独立写。全套最值钱的一单元，面试问增量更新全落在这里。

`src/core/hashing.ts` 写 `chunkIdFor(sourceId, text, occurrence)`，用 `sourceId`、正文的 sha256、同一文件内相同正文的出现序号三者一起哈希。改一个段落时其余块 id 不变，这是"改一个文件不重嵌全部"的前提。

`src/sync/plan.ts` 写 `planSync(input, stored)`，纯函数，输入是发现到的文件列表与已存状态，输出 `{ added, modified, removed, unchanged }`。不碰存储，不碰 embedder。

我会问三问。文件改名后旧 id 会怎样。同一段文字在一个文件里出现两次，两个 id 是什么关系。只改一个字会重嵌几个块。

### S7 sync 与 SQLite

你写 `src/sync/sync.ts` 与 `src/sync/watch.ts`，我写 `src/store/sqlite.ts` 并逐段讲 `node:sqlite` 的用法与 `Float32Array` 存储。

sync 的写顺序是嵌入、upsert、删除、写 source 状态。任一步失败要让该 source 保持旧状态并进入 `failed`，不能留下半套块。

换 embedder 的检测也在这里。`state().embedder` 与当前指纹不一致时，用 `scan({ vectors: false })` 取已存正文重嵌，不重读语料。chunker 版本变了才重读。

验收是第二次同步嵌入零块，用计数包装器断言，不靠日志。

### S8 路由与门面

你写 `src/retrieve/router.ts` 与 `src/rag.ts`，评测脚本改走真实代码。我写打包、`package.json` 的 exports 与 peer dependencies、`docs/consumer.md`。

路由默认两条规则，查询含四位以上连续数字走词法，短纯 ASCII 标识符走词法，其余走向量。规则写成有序数组，调用方可以整组替换。

验收是 `vp run eval` 的指标表与 S0 基线逐项一致，且 `search` 返回结果里带命中的路由名。

这一单元结束要能回答，为什么默认是路由不是融合，什么情况下该回头重测，规则写成数组而不是 if 链的理由。

## 门禁

三道，缺一不进下一单元。

测试绿。`vp test` 无过滤跑一遍，用例数记进交付说明。

行为有证据。至少一条走公开入口的命令输出，存进 `docs/proof/<单元>/`。

口头答辩。三句话讲清设计，接受三问。讲不通就回代码。

## 还没定的数字

覆盖率门槛已在 S0 实测填入：语句 77、分支 60、函数 70、行 79，一律向下取整。范围是 `src/**` 减去 `src/index.ts`、`src/eval/**`、`src/ingest/loaders/**`。门槛之后只升不降。

S4 起新增的 `src/core`、`src/store`、`src/sync`、`src/retrieve`、`src/embed` 会改变分母，每加一个目录都要重测一次再决定要不要抬门槛，不要让它自己滑下去。

`docs/baseline/eval.txt` 已落盘，并写明向量那一路跑起来了（MRR 0.795），不是 BM25 单路降级。

## 学习记录

放仓库根的 `learning/`，不进版本库。里面三类东西，每单元的预判与复盘、三句话答辩稿、我被追问的问题与你的答案。想在别处存就自己改路径，不要为了记录去动 `docs/`，那里只写工程事实。

## 附录 A 契约用例清单

这是"该测什么"，不是"该怎么实现"。S4 写契约套件时按这八条铺，S5 与 S7 各自实现一遍。

一条适配器要能被上层信任，必须回答这八件事。

写入后立刻能搜到，且相似度最高的就是刚写进去的那条。

按 id 删除后搜不到，且计数减一。

按 source 删除会连带它名下所有块一起消失，`sources()` 里不再有它。

状态能存进去、读回来，值是同一个。状态是给同步日志和 embedder 指纹用的，丢了就得全量重嵌。

扫描不带向量时，返回的每条记录都没有向量字段。这是给词法索引用，带上向量等于内存里存两份。

扫描带向量时，返回的值与写进去的一致。用小数向量往返一次，余弦相似度要高于 0.999999，否则说明存成了文本或精度被截断。

维度不一致的写入要拒绝，错误信息里要出现 `reindex`。静默接受混合维度是这类存储最难查的故障，排序会变形但不报错。

计数对得上。块数、source 数、删完之后的变化，都要能从 `stats()` 读出来。

## 附录 B 护栏自检的写法

护栏套件如果从没红过，就证明不了它能拦住东西。

做法是同一个套件跑两遍。一遍跑真实实现，必须全绿。另一遍跑一个故意写坏的实现，必须按名字报出失败。

坏的实现只需要坏在两处就够。适配器那份让扫描丢向量、让删除无效果。差分那份让所有文件都算作已修改。

自检本身也要有退出码。抓不到预期失败就以非零退出，否则它会静默地永远通过。

仓库已有 `scripts/verify/chunk-invariants-selftest.ts` 是同一个思路，照着它的结构写。

## 附录 C 测试文件的命名与位置

目录镜像源码。`src/store/sqlite.ts` 由 `tests/store/sqlite.test.ts` 覆盖，`src/sync/plan.ts` 由 `tests/sync/plan.test.ts` 覆盖。找测试不用翻目录。

`tests/helpers/` 只放脚手架，不放用例。临时目录、写文件树、冻结时钟、计数包装器都放这里，各自带一个自己的用例，因为它们塌了会连带一大片假失败。

`tests/regression/` 专放锁定已修 bug 的用例，文件名以 bug 的行为命名，不用 bug 编号。`pptx-one-slide-one-chunk` 比 `bug-1` 更容易在半年后读懂，也更容易判断新问题是不是同一条。

`tests/store/contract.ts` 不是测试文件，是导出 `describeStoreContract` 的套件工厂。它不带 `.test` 后缀，所以不会被直接当作用例跑。
