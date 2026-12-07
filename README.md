# ai-rag

面向生产可验证性的 TypeScript RAG 数据摄取管线与检索评测地基。

仓库当前聚焦 RAG 链路中最容易静默失真的两件事：**多格式文档摄取与切分**（`src/ingest/`），以及**位置金标驱动的检索对照评测**（`src/eval/`、`scripts/eval/`）。所有检索结论均来自真实语料与对照实验，不套用未经验证的行业默认做法。

---

## 核心实证结论：不要盲目融合，按查询类型路由

在 20 个跨格式文件（16 种格式、90 个切分块）和本地 `text-embedding-qwen3-embedding-4b`（2560 维）上，三轮对照实验推翻了「RRF 混合检索一定优于单路」的默认假设。

### 第一轮：13 条口语化可答题（`DEV_CASES`，top-10）

| 指标   | BM25  | 纯向量    | RRF 混合（等权 1:1） | RRF 混合（加权 1:2） |
| ------ | ----- | --------- | -------------------- | -------------------- |
| hit@1  | 46.2% | **76.9%** | 46.2%                | 69.2%                |
| hit@3  | 76.9% | **84.6%** | 69.2%                | 69.2%                |
| hit@5  | 76.9% | **84.6%** | 69.2%                | 69.2%                |
| hit@10 | 76.9% | 84.6%     | **92.3%**            | **92.3%**            |
| MRR    | 0.615 | **0.795** | 0.608                | 0.723                |

- RRF 等权融合（MRR 0.608）反而低于纯向量（0.795）甚至 BM25（0.615）。原因在于两路能力不对等：在词法盲区题（如中文问“数据库连接池最多开多少个连接”对应 JSON 路径 `$.database.pool.max: 20`）上，向量排第 1，BM25 返回完全无关块，融合后把正确答案从第 1 位压到第 7 位。
- 按题型分层的基线数据见 [docs/baseline/eval.txt](./docs/baseline/eval.txt)（`lookup` 向量 hit@5 100.0% vs BM25 85.7%；`temporal` 向量 100.0% vs BM25 50.0%；`aggregate` 聚合题属于单块检索的架构性盲区）。

### 第二轮：保持 gold 答案不变，只改查询措辞（分布偏差排查）

| 对照实验 | 查询类型                               | BM25 MRR  | 纯向量 MRR | 差值与结论      |
| -------- | -------------------------------------- | --------- | ---------- | --------------- |
| 实验一   | 口语化改写（当前 `DEV_CASES`）         | 0.615     | **0.795**  | 向量 +0.179     |
| 实验二   | 照抄原文措辞                           | 0.938     | **1.000**  | 几乎打平        |
| 实验三   | 精确值（学号 / ISBN / 端口等短标识符） | **0.900** | 0.467      | **BM25 +0.433** |

实验二说明第一轮的差距主要来自查询分布而非模型绝对能力；实验三证明在精确值查询（如 `20260005`、`6379`、`978-7-04-047274-0`）上，向量会把外形相近的编号拉近，BM25 显著占优。

### 第三轮：口语 + 照抄 + 精确值混合集（19 条）

| 检索策略           | hit@1     | hit@5     | MRR       |
| ------------------ | --------- | --------- | --------- |
| BM25               | 57.9%     | 84.2%     | 0.711     |
| 纯向量             | 73.7%     | 84.2%     | 0.772     |
| **按查询类型路由** | **78.9%** | **89.5%** | **0.833** |

路由规则只需两条：查询包含 4 位以上连续数字，或是纯 ASCII 短标识符，走 BM25；其余走向量。在两路各有独家优势的场景下，路由把 MRR 从纯向量的 **0.772** 提升到 **0.833**（hit@1 73.7% → 78.9%，hit@5 84.2% → 89.5%）。

> 说明：完整实验记录、反转过程与补充维度对照实验（`qwen3-embedding-4b` 截断 2560→1536→768 维 vs 切换 `nomic-embed-text-v1.5`）见 [docs/handoff.md](./docs/handoff.md) 与 [docs/proof/S1/07-verdict.md](./docs/proof/S1/07-verdict.md)。路由策略的正式库模块实现排在实施计划 S8（见 [docs/plan-pluggable-rag.md](./docs/plan-pluggable-rag.md)）。

---

## 为什么「位置金标 + 上界检查」比 chunkId 标注更稳

检索评测最容易腐烂的地方在标注方式：

```ts
// 脆弱：改一次块长、加一列或调整切分器，chunkId 全变，整套评测集失效
gold: [{ chunkId: "students.csv#3" }];

// 稳定：标注原文的物理位置，与切分策略、模型、向量库解耦
gold: [{ source: "students.csv", row: 2, mustContain: "薛若兰" }];
```

- **位置金标（`GoldEvidence`）**：`src/ingest` 在摄取阶段统一写入 `source` / `page` / `slide` / `row` / `sheet` / `path` / `heading` 元数据；`src/eval/metrics.ts` 通过 `matchesEvidence()` 按字段交集 + `mustContain` 内容核对判定命中。切换切分长度或更换加载器时，评测集无需重新标注。
- **零成本上界检查（`diagnoseUpperBound`）**：`scripts/eval/run.ts` 在调用任何检索或 embedding API 之前，先把 `k` 设为全库块数，检查每条 `gold` 在所有块里能否找到。上界没过只有两种原因——加载器漏读或切分切碎——此时调 top-k 或换 embedding 全部无效。这一步在写 `DEV_CASES` 时直接抓出过 JSONL 定位字段标错（`row` vs `path`）的问题。
- **刻意不算 precision**：在未标注负例的评测集上，把未标注块全算作不相关会得出虚低且误导调优的 precision，因此只输出 `hit@1` / `hit@3` / `hit@5` / `hit@10`、`MRR`、题型分层统计以及无答案题召回率。

---

## 47 种格式，5 种内容形态抽象

`src/ingest/`（20 个文件，约 1,590 行）把「怎么读文件」和「怎么切文本」拆成正交两层。新增格式只需在 `src/ingest/registry.ts` 增加一条 `FormatSpec`，切分、并发调度和失败隔离全部复用。

| 内容形态（`ContentKind`） | 支持扩展名（共 47 个）                                                                                                                                             | 切分策略与实现                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `record`（8）             | `.csv`、`.tsv`、`.tab`、`.xlsx`、`.xlsm`、`.jsonl`、`.ndjson`、`.json`                                                                                             | [chunkers/records.ts](./src/ingest/chunkers/records.ts)：单行/单对象成块、不重叠；超长行切分时自动保留学号/ID 前缀 |
| `prose`（7）              | `.pdf`、`.docx`、`.rtf`、`.epub`、`.txt`、`.log`、`.text`                                                                                                          | [chunkers/prose.ts](./src/ingest/chunkers/prose.ts)：按页/章边界隔离后按长度切分（默认 400 字 / 重叠 60 字）       |
| `markup`（7）             | `.md`、`.markdown`、`.html`、`.htm`、`.rst`、`.adoc`、`.asciidoc`                                                                                                  | [chunkers/markup.ts](./src/ingest/chunkers/markup.ts)：先按标题切节，节内再切块且每个子块保留所属标题              |
| `code`（21）              | `.ts`、`.tsx`、`.js`、`.jsx`、`.mjs`、`.cjs`、`.py`、`.go`、`.rs`、`.java`、`.c`、`.h`、`.cc`、`.cpp`、`.hpp`、`.rb`、`.php`、`.swift`、`.scala`、`.sol`、`.proto` | [chunkers/code.ts](./src/ingest/chunkers/code.ts)：沿函数与类边界切分                                              |
| `unit`（4）               | `.pptx`、`.odp`、`.ods`、`.odt`                                                                                                                                    | [chunk.ts](./src/ingest/chunk.ts)：加载器已按幻灯片 / 工作表 / 标题归组，切分阶段原样通过                          |

工程边界设计：

- **加载器延迟 `import`**：`pdf-parse`、`mammoth`、`exceljs`、`officeparser` 等重型解析库在真正处理到对应格式时才按需加载，缺失可选依赖时只影响该类格式，不拖垮整个进程。
- **失败是返回值而非异常**：`ingest()` 返回 `{ ok: true, value } | { ok: false, error }`；`ingestDirectory()` 内置并发闸门与单文件失败隔离，遇到不支持的扩展名静默跳过，遇到空文件显式返回 `ok: false`。
- **支持路径与上传双入口**：支持 `{ kind: "path", path }` 和 `{ kind: "blob", blob, displayName }`，无扩展名上传时按 11 种常见 MIME 兜底。

---

## 3 步离线快速验证（无需 GPU / 无需本地模型）

项目使用 [Vite+](https://viteplus.dev/)（`vp` / `vpx`）统一管理包、脚本、检查和测试，要求 Node.js 24+。以下 3 步完全离线运行，不需要配置任何 API Key 或本地 embedding 服务：

### 1. 安装依赖并生成 20 个跨格式模拟语料

```bash
vp install
vp run fixtures
```

会在 `data/samples/` 生成 20 个真实文件（覆盖 16 种格式，含 1 个空文件 `empty.txt` 与 1 个不支持格式 `unsupported.png`）。生成 PDF 需要系统中文字体（Windows / macOS 开箱可用；Linux 需安装 `fonts-wqy-zenhei`）。

### 2. 运行切分上界检查与 BM25 降级评测

```bash
vpx ./scripts/eval/run.ts
```

直接用 `vpx` 运行可跳过 `.env.local` 依赖，在无 embedding 服务时自动降级为 BM25 单路并输出完整报告。预期关键输出：

- `摄取：90 块（1 个文件跳过）`
- `切分上界检查：全部用例的证据都能在块里找到 ✓`
- BM25 基线：`hit@1 46.2%`、`hit@3 76.9%`、`hit@5 76.9%`、`MRR 0.615`

### 3. 运行离线单元测试与回归测试

```bash
vp test
```

全部用例自造临时样本、不联网、不依赖 `data/samples/`，预期 10 个测试文件、18 条用例全绿（包含锁定 PPTX 按页归组、ODT 标题去重、RTF/ODP 正文召回、ODP 格式标签、超长 CSV 记录保留学号的 5 条回归测试）。

### 可选：接入 Embedding 服务跑完整多路对比

如果本机运行了 LM Studio / Ollama 或有 OpenAI 兼容的 `/v1/embeddings` 接口：

```bash
cp .env.example .env.local
# 编辑 .env.local，填入 EMBEDDING_BASE_URL / EMBEDDING_MODEL / EMBEDDING_API_KEY
vp run eval
```

即使 `.env.local` 中的 embedding 服务未启动，`probeEmbeddings()` 探活失败后仍会自动降级为 BM25 单路，不会崩溃。

---

## 代码使用示例

```ts
import { ingest, ingestDirectory } from "./src/ingest/index.ts";

// 批量摄取目录（并发上限 4，单文件失败不中断整批）
const results = await ingestDirectory("./data/samples", { concurrency: 4 });

for (const result of results) {
  if (!result.ok) {
    console.warn(`${result.error.source}: ${result.error.reason}`);
    continue;
  }

  // 每个 chunk 均携带定位元数据（source / page / slide / row / sheet / path / heading）
  for (const chunk of result.value.chunks) {
    console.log(chunk.metadata, chunk.pageContent.slice(0, 40));
  }
}

// 单个 Blob 上传（支持按 MIME 兜底识别格式）
const uploaded = await ingest({
  kind: "blob",
  blob: new Blob(["学号,姓名\n20260001,薛若兰"], { type: "text/csv" }),
  displayName: "upload",
});
```

更多可运行示例见 `examples/`：

```bash
vpx ./examples/01-ingest-directory.ts   # 目录批量摄取
vpx ./examples/02-ingest-upload.ts      # Blob 上传 + MIME 兜底
vpx ./examples/03-inspect-chunks.ts     # 查看各格式实际切分块
```

---

## 核心代码与文档导航

```text
src/
  ingest/                  # 可复用生产摄取模块（20 文件，47 种扩展名）
    index.ts               # 对外出口：ingest / ingestDirectory / supportedExtensions
    ingest.ts              # 单文件与并发闸门批量摄取、失败隔离、maxChunksPerFile
    registry.ts            # 47 个扩展名注册表 + 11 种 MIME 兜底
    chunk.ts               # 按 5 种 ContentKind 分派切分器
    types.ts               # Source / FormatSpec / ContentKind / IngestResult
    loaders/               # 11 个格式加载器（按需动态 import，写入定位 metadata）
    chunkers/              # 4 个形态切分器（records / prose / markup / code）
  eval/
    types.ts               # EvalCase / GoldEvidence / Retriever
    metrics.ts             # 位置匹配 matchesEvidence、hit@k、MRR、题型分层统计
scripts/
  generate-fixtures.ts     # 从纯 TS 语料生成 20 个跨格式真实文件
  fixtures/                # 语料内容（content.ts）、二进制构造器（builders.ts）、15 条评测用例（eval-cases.ts）
  eval/                    # BM25 中文 bigram 检索、向量检索 + RRF + 探活、评测运行器
  verify/                  # chunk-inventory 行为基线与切分不变量验证
tests/
  ingest/contract.test.ts  # 摄取公开契约测试
  regression/              # 5 个真实 bug 的行为回归测试（详见 tests/regression/README.md）
```

| 文档                                                       | 内容                                                       |
| ---------------------------------------------------------- | ---------------------------------------------------------- |
| [docs/handoff.md](./docs/handoff.md)                       | 架构决策、三轮对照实验原始数据、结论反转史、9 个已修真 bug |
| [docs/ingest.md](./docs/ingest.md)                         | 摄取模块设计、新增格式方法与已知格式解析边界               |
| [docs/eval.md](./docs/eval.md)                             | 位置金标、上界检查、指标口径与失败用例诊断                 |
| [docs/eval-todo.md](./docs/eval-todo.md)                   | 评测集扩充、test 集隔离门禁、生成层评测设计                |
| [docs/plan-pluggable-rag.md](./docs/plan-pluggable-rag.md) | 可插拔存储 / 增量同步 / 检索路由实施路线与门禁标准         |
| [docs/baseline/eval.txt](./docs/baseline/eval.txt)         | 带向量基线的原始命令行实测输出                             |

## 常用开发命令

```bash
vp check                  # 格式 + lint + TypeScript 类型检查
vp test                   # 运行单元与回归测试
vp test --coverage        # 带覆盖率门槛检查（当前门槛：语句 87 / 分支 71 / 函数 93 / 行 90）
vp run fixtures           # 重建 data/samples 模拟语料
vpx ./scripts/eval/run.ts # 离线运行上界检查 + BM25 评测
vp run eval               # 读取 .env.local 运行完整多路评测
vp run build              # 打包库到 dist/
```
