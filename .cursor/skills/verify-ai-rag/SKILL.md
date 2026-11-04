---
name: verify-ai-rag
description: "驱动 ai-rag 的真实入口（src/ingest 摄取 + scripts/eval 检索评测），证明改动真的生效，并取证。它是库+CLI 项目，没有 Web UI：摄取走 vpx 脚本，检索评测走 vp run eval。改动 loaders/、chunkers/、registry.ts、eval 用例或指标后，在提交前跑它。Use for /verify-ai-rag, or when a change needs proof that ingestion still extracts text and retrieval still finds evidence."
---

# 驱动 ai-rag 并取证（`verify-ai-rag`）

这个项目**没有 Web UI、没有服务器端口**。用户真正触摸到的是两个东西：

1. **摄取**：给一个文件，拿回标准化的块。公开入口是 `src/ingest/index.ts` 的 `ingest` / `ingestDirectory`。
2. **检索评测**：给一批标注用例，拿回 hit@k / MRR 和逐条错例。入口是 `scripts/eval/run.ts`。

所以"驱动应用"= 用 `vpx` 跑真实脚本，不是开浏览器。

---

## Launch（怎么启动）

### 前置：语料

`data/samples` 是**生成物**，不入库（`data/samples/**` 在 `vite.config.ts` 里被 fmt/lint 忽略）。
空目录时先生成：

```powershell
vp run fixtures
```

预期：在 `data/samples` 落 **18 个文件、16 种格式**。**必须达到 18 个文件 / 90 个块**，
低于这个数说明语料没生成全，后面的数字都不作数。

### 前置：embedding 服务（只有评测的向量那一路需要）

```powershell
Test-NetConnection -ComputerName 127.0.0.1 -Port 1234 -InformationLevel Quiet
```

- `True` → 评测会跑出 BM25 / 向量 / 混合 4 行。
- `False` → 评测**自动降级为 BM25 单路**，不会崩。这是设计行为，不是故障。
  但此时你**只能**拿 BM25 的数字当基线，别拿它跟历史向量数字比。

`.env.local` 提供两组独立变量（`BASE_URL` 与 `EMBEDDING_BASE_URL` 是两个不同服务，
不要合并——合并过一次，直接把 embedding 请求打到对话网关，报 404 model not found）。

**就绪判定**：`vp run fixtures` 退出码 0，且 `data/samples` **递归共 20 个文件**
（顶层 18 个 + `src/` 下 2 个 `.ts`）。

### 没有常驻进程

本项目没有服务器，因此**没有 teardown**，跑完命令即结束。唯一需要清理的是临时脚本
（见 Cleanup）。

---

## Doctor（这个环境值不值得驱动）

一条只读检查，跑在怀疑"环境不对"的时候：

```powershell
cd d:\project\ai-rag
Write-Output "--- 语料 ---"; (Get-ChildItem data\samples -File -Recurse | Measure-Object).Count
Write-Output "--- 依赖 ---"; Test-Path node_modules/vite-plus
Write-Output "--- 工具链 ---"; vp --version
Write-Output "--- 基线检查 ---"; vp check 2>&1 | Select-Object -Last 3
```

判读：

| 项                        | 健康值                           | 不健康时                                           |
| ------------------------- | -------------------------------- | -------------------------------------------------- |
| `data/samples` 递归文件数 | **20**                           | 少 → 跑 `vp run fixtures`；多了 → 上次跑测试的残留 |
| `node_modules/vite-plus`  | `True`                           | 跑 `vp install`                                    |
| `vp check`                | `pass:` 两行（格式 + lint/类型） | 先修，别在红基线上取证                             |

> `vp test` 当前**是红的**：`tests/` 是空目录，Vitest 报 `No test files found` 并退出 1。
> 这是仓库的已知状态（`docs/handoff.md` 第六节），不是环境坏了。
> 判定环境健康**只看 `vp check`**，不要用 `vp test`。

---

## Drive（怎么驱动）

### 路径一：摄取取证（主力，零 API 成本）

用仓库自带的示例脚本，它们就是"用户会怎么用"的示范：

```powershell
vpx ./examples/01-ingest-directory.ts
vpx ./examples/02-ingest-upload.ts
vpx ./examples/03-inspect-chunks.ts
```

- `01` 批量摄取一个目录（并发闸门 + 失败隔离）。
- `02` Blob 上传 + MIME 兜底（没有真实路径的场景）。
- `03` 摊开看每种格式的切分结果（**看切分对不对，就看这个**）。

`03` 是最重要的一个：它不经过检索，直接打印块，所以能肉眼判断
"PPTX 是不是一页一块"、"Markdown 子块是不是带了标题"这类切分问题。

### 路径二：端到端检索评测（会花 API，慢 ~80 秒）

```powershell
vp run eval
```

**这条命令在改动后永远要跑**，因为它同时验证三件事：

1. 摄取还能读完全部 20 个文件（`摄取：90 块（1 个文件跳过）`）。
2. 切分上界检查通过（`切分上界检查：全部用例的证据都能在块里找到`）。
3. 四路检索指标没有塌陷。

输出里**看这四个位置**，别的都是诊断：

| 输出片段                                     | 期望           | 异常含义                                           |
| -------------------------------------------- | -------------- | -------------------------------------------------- |
| `摄取：90 块`                                | 90             | 块数变了 → 切分改了，需要你明确确认这是有意的      |
| `切分上界检查：全部用例的证据都能在块里找到` | 通过           | 出现"找不到"→ 切分或加载器坏了，**别先调检索参数** |
| `检索指标对比` 表的 `BM25` 行                | 与上次基线接近 | 大幅下降 → 检索层或语料坏了                        |
| `无答案题仍然返回结果的比例`                 | 当前是 100%    | 这是已知缺口，不是新 bug                           |

### 路径三：单文件精确验证（改动某个加载器时用）

想只验一个格式，用一次性脚本（见下方 Cleanup，跑完删）：

```typescript
import { ingest } from "../src/ingest/index.ts";

const result = await ingest({ kind: "path", path: "./data/samples/students.csv" });
if (!result.ok) throw new Error(result.error.reason);
for (const chunk of result.value.chunks) {
  console.log(JSON.stringify(chunk.metadata), "|", chunk.pageContent.slice(0, 60));
}
```

**必须验的边界**（这三条是 `IngestResult` 契约，不是 happy path）：

| 输入                                    | 期望                                                |
| --------------------------------------- | --------------------------------------------------- |
| `data/samples/unsupported.png`          | `ok: false`，reason 为 `不支持的格式: .png`         |
| `data/samples/empty.txt`                | `ok: false`，reason 为 `文件里没有可提取的文本`     |
| `data/samples/students.csv` 第 2 条记录 | `metadata.row === 3`（含表头偏移），正文含 `薛若兰` |

失败必须是**返回值**而不是抛异常——`ingest` 内部 `catch` 后返回 `{ ok: false }`。
如果你看到异常冒泡到顶层，那是契约被破坏了。

---

## Evidence（取证标准与存放）

### 什么算证明

- **走真实入口**：`ingest` / `ingestDirectory` / `vp run eval`。不要用内部函数（`chunkMarkup` 等）
  冒充"摄取正常"——内部函数过了不代表入口过了。
- **同时记录动作和结果状态**：命令 + 退出码 + 关键输出行，不是只贴最后一行结论。
- **验证副作用**：改加载器时要检查 `metadata`（`source` / `page` / `slide` / `row` / `sheet` / `path` / `heading`），
  不只是正文。`docs/handoff.md` 的教训：ODP 的 `format` 曾被标成 `pptx`，正文全对但按格式过滤会张冠李戴。
- **别信"降级"的名义**：评测在 embedding 不可用时降级成 BM25 仍会打印一张漂亮的表。
  取证时必须写明**这次是几路**——表头只有 `BM25` 一列就说明向量没跑，不能当作"向量仍然正常"。

### 放哪

```
docs/proof/<日期>-<改了什么>/
  01-command.txt      执行的命令 + 退出码
  02-output.txt       完整输出（不要截断关键段落）
  03-verdict.md       这次的期望 vs 实际，以及"这证明了什么 / 没证明什么"
```

`docs/proof/` 需要时自己建。**清理时绝不删 `docs/proof/`**——它就是要长期留下的证据。

---

## Cleanup（清理）

- 本项目无常驻进程，无需杀端口。
- 一次性脚本一律放 `scripts/.tmp-*.ts`，**跑完立即删除**，不要留在仓库里。
  删除用 `Remove-Item`，不要 `git clean`（仓库无提交，`git clean` 会误伤全部未跟踪文件）。
- `data/samples` 是生成物：只有在你想确认"从零能重建"时才删，删完必须 `vp run fixtures` 重跑。
- `verify-out.txt` 这类重定向产物跑完删除。
- **不要在清理里删 `docs/proof/`**。

---

## Helpers

| 脚本                                 | 用途                             | 调用                                       |
| ------------------------------------ | -------------------------------- | ------------------------------------------ |
| `examples/03-inspect-chunks.ts`      | 摊开看每格式的切分结果           | `vpx ./examples/03-inspect-chunks.ts`      |
| `scripts/verify/chunk-invariants.ts` | 切分不变量有界穷举（另一支技能） | `vpx ./scripts/verify/chunk-invariants.ts` |
| `scripts/generate-fixtures.ts`       | 重建 `data/samples`              | `vp run fixtures`                          |

两个技能的分工：`verify-chunk-invariants` 管**切分性质**，`verify-ai-rag` 管**端到端跑得通 + 有证据**。
改切分时两个都跑；改加载器时只需 `verify-ai-rag`。

---

## 已知环境事实（别当成 bug 去修）

- `data/samples` 递归共 20 个文件（顶层 18 + `src/` 下 2 个 `.ts`），其中 `unsupported.png` 是**故意**放的，
  专门测"不支持的格式"分支（`listFiles` 会静默过滤掉它）。所以 `摄取：90 块（1 个文件跳过）`
  里那个"跳过 1 个"指的是 png；真正**失败**的是 `empty.txt`（0 字节，无文本可提取）。
- 注册表声明 47 个扩展名，但语料只覆盖 16 种格式。**未覆盖的格式坏了不会被评测发现**
  （reST 分节缺陷就是这么潜伏下来的，见 `verify-chunk-invariants`）。
- `vp check` 全绿、`vp test` 红，这是当前基线。
