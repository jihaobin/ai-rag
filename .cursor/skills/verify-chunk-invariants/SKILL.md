---
name: verify-chunk-invariants
description: "检查文档切分（src/ingest/chunk.ts 与 chunkers/）是否仍然满足 5 条不变量：每块带本节标题、一块不混两节、每节都产出块、记录标识跟着每块走、放得下的记录不切。改动 chunk.ts、chunkers/**、registry.ts 的 kind 声明或块长默认值后，在提交前跑它。Use for /verify-chunk-invariants, or when a change touches chunking, splitting, 块长, 标题, 学号 metadata, or 切分."
---

# 验证切分不变量（`verify-chunk-invariants`）

## 这个验证在防什么

切分是"一改就坏、不测发现不了"的地方（`docs/handoff.md` 第六节点名过）：
坏了不会抛异常，摄取照样 `ok: true`，只是检索时永远查不到——错误一路飘到评测分数里，
而评测分数本身有 ±15% 的噪音，你分不清是切分坏了还是噪声。

所以这里不测"某个文件切出来几个块"，而是测**在文档形状的整个小空间上都该成立的性质**。

## 覆盖的代码

| 文件                                      | 看什么                                            |
| ----------------------------------------- | ------------------------------------------------- |
| `src/ingest/chunk.ts`                     | 形态分派、`DEFAULT_CHUNK` / `RECORD_CHUNK` 默认值 |
| `src/ingest/chunkers/markup.ts`           | INV-A / INV-B / INV-C（标题分节）                 |
| `src/ingest/chunkers/records.ts`          | INV-D / INV-E（记录不切、标识前缀）               |
| `src/ingest/chunkers/prose.ts`、`code.ts` | 只受块长默认值影响                                |
| `src/ingest/registry.ts`                  | 只有 `kind` 字段的改动会影响这里                  |

`src/index.ts` 是用户试验脚本，**与验证无关，不要为了让它通过而改它**。

## 五条不变量（不要放宽它们）

| ID    | 性质                                 | 破坏后的用户可见后果                         |
| ----- | ------------------------------------ | -------------------------------------------- |
| INV-A | 每个块都带着它所在节的标题           | 一块只有"点击下一步"，脱离标题无法被检索命中 |
| INV-B | 一个块不混两节的内容                 | 命中后模型看到两段不相干内容拼接，答案串味   |
| INV-C | 每一节都至少产出一个块               | 整节静默消失，但摄取仍报成功——最隐蔽         |
| INV-D | 记录切碎后，标识（学号）跟着每一块走 | 块不知道属于谁，引用回不到原始行             |
| INV-E | 放得下的记录不切                     | 一条完整事实被拆成半条，名字和分数对不上     |

## 怎么跑

```powershell
vpx ./scripts/verify/chunk-invariants.ts
```

- 退出码 `0`：全部成立。
- 退出码 `1`：有不变量被违反，输出反例（哪一节的正文进了哪一块、哪个块丢了标题）。

输出是中文。Windows 控制台若出现乱码（`?` 或方块），改用管道落盘再读：

```powershell
vpx ./scripts/verify/chunk-invariants.ts > verify-out.txt 2>&1; Get-Content verify-out.txt
```

## 验证的边界（说清楚，别当成全量证明）

- **有界穷举**：节数 ≤ 3，每节正文 ≤ 2 行，块长 ∈ {400, 60}，记录块长 ∈ {800, 80}，记录长度取 2 / 40 / 300 次重复。
- **只覆盖两种标题写法**：Markdown 的 `#`、reST 的"标题 + 等号下划线"。HTML 的 `<h1>` 走 `loadHtml`，不在本验证内。
- **只验证切分**，不验证加载器是否把文本读出来了（那是 `vp run eval` 的上界检查在管）。
- 过了这个验证**不等于**切分对；它只保证上面 5 条不变量在这些形状内成立。

## 结果怎么读

**先分清"真缺陷"和"建模错误"**：

- 反例里说某节的正文进了别的块 → 是真缺陷，去 `chunkers/` 里找那个分节实现。
- 反例说某节整节消失 → 通常是 `splitSections` 的 `flush` 条件或空正文判断写错了。
- 只有当**不变量本身写错了**（比如它要求的标题格式这个仓库根本不支持），才改验证器；
  为了让结果变绿而放宽不变量，等于把报警器拆掉。

### 当前已知的真实缺陷（验证器首次运行就抓到的）

**reST 标题分节失效。** 输入

```
安装
====

正文A #S1B1#

故障排查
========

正文B #S2B1#
```

### 已修复：reST 标题分节失效（2026-11-03）

**曾经的症状**：上例期望 2 块，实际切成 **1 块**，两节正文混在一起（INV-B 违反）。

**原因**：`markup.ts` 的 reST 分支要求 `!heading` 才认下划线标题。第一节的 `heading`
一旦被赋值，后面所有下划线标题都不再被识别；`flush()` 又只在遇到下一个标题时才切，
于是第二节正文并进了第一节的块。

**修法**：判据改成"正文最后一行非空"，把那一行摘出来当标题、先收尾上一节再开新节。
这个判据同时区分了 Markdown 的 `---` 水平分割线（它前面是空行，不算标题）。

**回归证据**（2026-11-03）：

- `vpx ./scripts/verify/chunk-invariants.ts` → `全部不变量成立 OK`，30 种形状全过。
- `vpx ./scripts/verify/chunk-invariants-selftest.ts` → 两种退化仍被抓到，
  `真实实现当前是否已违反不变量: 否`。
- `vp run eval` → `摄取：90 块`，指标与修复前逐位一致（BM25 MRR 0.615 / 向量 0.795）。
- Markdown 侧专项：`# 第一节 / 正文A / --- / 正文B` 仍是 **1 块**，`---` 留在块内，
  没有被误判成标题。

> 为什么这个缺陷长期没被发现：`data/samples` 没有 `.rst` 语料
> （`scripts/generate-fixtures.ts` 只生成 16 种格式），所以真实数据从未走过这条路径。
> **推论**：注册表声明 47 个扩展名，但只有 16 种被语料覆盖——
> 新增格式验证时不能只看 `vp run eval` 是否绿。

## 证明它真的会失败（验证器自检）

一个从没失败过的检查证明不了任何事。用两个**故意改坏**的变体确认它拦得住：

```powershell
vpx ./scripts/verify/chunk-invariants-selftest.ts
```

- 退化"完全不分成节" → 必须报 INV-B。
- 退化"切了但丢标题" → 必须报 INV-A。
- 退出码 `0` 表示两种退化都抓到了。

## 改了被覆盖的代码之后怎么办

本验证覆盖的文件与函数：
`chunkDocuments`（`chunk.ts`）、`chunkMarkup` / `splitSections`（`chunkers/markup.ts`）、
`chunkRecords` / `buildIdentifierPrefix`（`chunkers/records.ts`）。

- 只改注释、日志、不改行为 → 直接跑一遍，绿了就继续。
- 改了分节规则、块长默认值、`ContentKind` 的归属 → 先跑验证，再跑
  `vp run eval`（看切分上界检查那一行），两者都绿才算没破坏。
- **确认验证仍然如实描述代码后**，再把下面这行同步标记往前推。

```
# 验证与代码同步于：git 无提交（仓库尚未 init commit），文件 mtime 2026-11-03
```

本仓库目前 `git` 没有任何提交（`git rev-parse HEAD` 会失败），所以同步标记用的是
文件修改时间。**等仓库有了第一个 commit，把上面这行改成 commit hash**——那才是可靠的锚点。

## 发现真缺陷时

按 `docs/handoff.md` 的约定：报给用户，说明反例形状和影响面，不要为了让验证变绿而
改验证器，也不要顺手改产品代码（除非用户要求）。这条 reST 缺陷就应当这样处理。
