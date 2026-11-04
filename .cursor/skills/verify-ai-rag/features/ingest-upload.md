# 上传（Blob）摄取

## 用户看到什么

浏览器/服务端上传场景没有真实路径，只有 `Blob` + 文件名。
系统仍要认出格式、切分、并把 `source` 记成原始文件名（后面做引用全靠它）。

## Sub-features

- `Source` 是联合类型：`{ kind: "path", path }` 或 `{ kind: "blob", blob, displayName }`。
- 有扩展名 → 查扩展名表；无扩展名 → 查 `EXTENSION_BY_MIME`。
- `source` metadata 记为 `displayName`，不是临时路径。
- 47 个扩展名对 MIME 只映射 11 个常见类型，其余无扩展名上传会失败（合理）。

## How to get to it (user POV)

```typescript
const blob = new Blob([bytes], { type: "text/csv" });
const result = await ingest({ kind: "blob", blob, displayName: "students.csv" });
```

## Driving it with vpx

```powershell
vpx ./examples/02-ingest-upload.ts
```

实测输出：

```
模块支持 47 种扩展名
student-handbook.pdf  -> pdf / prose / 3 块
students.xlsx         -> xlsx / record / 14 块
annual-report.pptx    -> pptx / unit / 4 块
没有扩展名时，靠 MIME 兜底：成功识别为 csv，12 块
```

## 什么状态算它真的工作

| 检查                           | 期望值（实测）                          |
| ------------------------------ | --------------------------------------- |
| `supportedExtensions().length` | **47**                                  |
| pdf 上传                       | `format=pdf`，`kind=prose`，**3 块**    |
| xlsx 上传                      | `format=xlsx`，`kind=record`，**14 块** |
| pptx 上传                      | `format=pptx`，`kind=unit`，**4 块**    |
| 无扩展名 + `text/csv`          | 成功，**12 块**                         |
| `metadata.source`              | 等于 `displayName`，不含盘符            |

## Gotchas

- 无扩展名时**只有 MIME 表里那 11 种**能识别。`application/octet-stream` 会失败——
  这是有意的保守行为，不是 bug。
- `source` 必须是 `displayName`。若变成了 `blob:...` 或临时路径，引用会断，且**不会报错**。
- 上传路径不经过 `listFiles`，所以不支持的格式会**显式返回失败**（而不是像目录那样静默跳过）。
  这两条路径的失败语义不同，别互相套用。
