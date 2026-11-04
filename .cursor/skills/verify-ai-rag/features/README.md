# ai-rag 特性地图

这是 `verify-ai-rag` 技能的"要验哪些东西"索引。每个文件写一个用户可见的能力：
它是什么、怎么进入、怎么驱动、什么状态算它真的工作。

**怎么用**：改了什么，就翻到对应文件照着驱动一遍。不要只驱动"最方便的那一个入口"——
地图列出的入口都驱动过一遍，才算这次改动验完了。

## 两个用户可见的表面

| 表面     | 用户动作                   | 入口                                                  |
| -------- | -------------------------- | ----------------------------------------------------- |
| 摄取     | "把这份文件变成可检索的块" | `ingest` / `ingestDirectory`（`src/ingest/index.ts`） |
| 检索评测 | "这批问题，系统找得准吗"   | `scripts/eval/run.ts`                                 |

没有 Web UI、没有常驻服务、没有端口。所有验证都是 `vpx` / `vp run` 跑一次命令。

## 特性清单

| 文件                                       | 覆盖                       | 何时该跑                                         |
| ------------------------------------------ | -------------------------- | ------------------------------------------------ |
| [ingest-single.md](ingest-single.md)       | 单文件摄取 + 失败契约      | 改 `ingest.ts`、任一 loader、`registry.ts`       |
| [ingest-directory.md](ingest-directory.md) | 批量摄取 + 并发 + 失败隔离 | 改 `ingestDirectory`、`listFiles`、并发闸门      |
| [ingest-upload.md](ingest-upload.md)       | Blob 上传 + MIME 兜底      | 改 `specFromBlob`、`EXTENSION_BY_MIME`           |
| [chunking.md](chunking.md)                 | 分形态切分 + metadata 定位 | 改 `chunkers/**`、`chunk.ts`、块长默认值         |
| [eval-retrieval.md](eval-retrieval.md)     | 端到端检索指标 + 上界检查  | 改 `eval/**`、`scripts/eval/**`、`eval-cases.ts` |

## 不在本技能范围

- **切分性质的穷举验证** → 用 `verify-chunk-invariants`（`chunkers/markup.ts`、`records.ts`）。
- **生成层（回答质量）** → 尚未实现，无入口可驱动。
- **`src/index.ts`** → 用户自己的试验脚本，不驱动、不修改。
