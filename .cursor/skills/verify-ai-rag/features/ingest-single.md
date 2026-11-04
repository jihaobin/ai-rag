# 单文件摄取

## 用户看到什么

给一个文件路径，拿回一批标准化的块，每块带 `source` 和位置 metadata。
失败不抛异常，返回 `{ ok: false, error: { source, reason } }`。

## Sub-features

- 按扩展名查注册表，47 个扩展名覆盖 16 种实际格式。
- 按 `ContentKind` 分派切分（`record` / `prose` / `markup` / `code` / `unit`）。
- 统一盖章 `format` 与 `kind` 到每块 metadata。
- 失败三态：不支持的格式、无文本可提取、加载器抛错（被 `catch` 转成 `ok: false`）。
- `maxChunksPerFile` 截断，防止单文件冲爆向量库。

## How to get to it (user POV)

```typescript
import { ingest } from "../src/ingest/index.ts";
const result = await ingest({ kind: "path", path: "./data/samples/students.csv" });
```

## Driving it with vpx

```powershell
vpx ./examples/03-inspect-chunks.ts
```

看它打印的每种格式的块数与 metadata。这是唯一不经过检索就能判断切分对不对的入口。

单文件精查（一次性脚本，放 `scripts/.tmp-*.ts`，跑完删）：

```typescript
import { ingest } from "../src/ingest/index.ts";
const r = await ingest({ kind: "path", path: "./data/samples/students.csv" });
if (!r.ok) throw new Error(r.error.reason);
console.log(r.value.format, r.value.kind, r.value.chunks.length);
```

## 什么状态算它真的工作

| 检查                 | 期望值（实测）                         |
| -------------------- | -------------------------------------- |
| `students.csv`       | `format=csv`，`kind=record`，**12 块** |
| csv 第 1 条记录      | `metadata.row === 2`，正文含 `薛若兰`  |
| `students.xlsx`      | **14 块**，每块带 `sheet=全部学生`     |
| `annual-report.pptx` | **4 块**，每块带 `slide=1..4`          |
| `unsupported.png`    | `ok:false`，`不支持的格式: .png`       |
| `empty.txt`          | `ok:false`，`文件里没有可提取的文本`   |

块数变化不一定是 bug，但**必须是你有意为之**。

> **关于 `row` 的偏移**：`csv.ts` 里写的是 `index + 2`（1 行表头 + d3-dsv 的 0 基索引），
> 但 `dsvFormat().parse()` **本身已经消耗掉表头行**，所以第 1 条数据记录拿到的是 `row: 2`，
> 正好等于它在原始文件里的真实行号。这是正确的，不要再"修正"成 `+1`。

## Gotchas

- **`row` 是原始文件行号，不是数组下标。** 断言 `row === 2` 会误判成失败。
- **失败是返回值，不是异常。** 如果你写的验证脚本需要 `try/catch` 才能拿到错误，
  说明 `ingest` 的契约被破坏了。
- `.png` 返回"不支持的格式"是**正常**的——它在 `data/samples` 里是故意放的负例。
- 加载器是延迟 `import` 的。缺少可选依赖（如 `pdf-parse`）时只有那一类文件报错，
  整个模块不该崩。若 `vpx ./examples/03-inspect-chunks.ts` 直接崩在 import 阶段，
  那就是延迟加载被改坏了。
