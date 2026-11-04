# ai-rag

一个 RAG 系统的数据管线与评测地基。

## 文档索引

| 文档                                                       | 内容                                                             |
| ---------------------------------------------------------- | ---------------------------------------------------------------- |
| [docs/plan-pluggable-rag.md](./docs/plan-pluggable-rag.md) | **实施计划与进度表：可插拔模块的单元顺序、分工、测试规则、门禁** |
| [docs/handoff.md](./docs/handoff.md)                       | 交接文档：当前状态、设计决策、实测结论、踩过的坑、下一步         |
| [docs/ingest.md](./docs/ingest.md)                         | 摄取模块：47 种格式、五种内容形态、已知格式边界                  |
| [docs/eval.md](./docs/eval.md)                             | 评测集怎么建：证据标位置、上界检查、指标口径                     |
| [docs/eval-todo.md](./docs/eval-todo.md)                   | 三个待办的"为什么做、怎么做"                                     |

新接手请先读 `docs/plan-pluggable-rag.md` 的进度表，再读 `docs/handoff.md`。

## 常用命令

```bash
vp install        # 装依赖
vp run fixtures   # 生成 20 个格式各异的模拟语料到 data/samples
vp run eval       # 跑检索评测（需 LM Studio 在 127.0.0.1:1234 提供 embedding）
vp check          # 格式 + lint + 类型检查
vp test           # 单元测试
```

`vp run eval` 在 embedding 服务不可用时会自动降级为 BM25 单路，不会崩。

## 快速上手

```ts
import { ingestDirectory } from "./src/ingest/index.ts";

const results = await ingestDirectory("./data/samples", { concurrency: 4 });

for (const result of results) {
  if (!result.ok) {
    console.warn(`${result.error.source}: ${result.error.reason}`);
    continue;
  }

  // 每个 chunk 都带 location 元数据（page / slide / row / sheet / path / heading）
  for (const chunk of result.value.chunks) {
    console.log(chunk.metadata, chunk.pageContent.slice(0, 40));
  }
}
```

## 环境变量

`.env.local` 里有两组，指向两个**独立服务**，不要混用：

```bash
# 对话模型（magpie 网关）
BASE_URL="http://127.0.0.1:3425/v1"
API_KEY="magpie"

# embedding（LM Studio 本地）
EMBEDDING_BASE_URL="http://127.0.0.1:1234/v1"
EMBEDDING_MODEL="text-embedding-qwen3-embedding-4b"
EMBEDDING_API_KEY="lm-studio"
```

## Development

- Install dependencies:

```bash
vp install
```

- Run the unit tests:

```bash
vp test
```

- Build the library:

```bash
vp pack
```
