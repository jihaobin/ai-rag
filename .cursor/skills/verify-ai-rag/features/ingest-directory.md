# 批量摄取目录

## 用户看到什么

给一个目录，拿回数组，长度等于**支持的文件数**，每个元素是一份 `IngestResult`。
一个文件坏了不该拖垮整批。

## Sub-features

- `listFiles` 递归列举，跳过 `node_modules` / `.git` / `dist` / `.next` / `coverage`。
- 不支持的扩展名**直接跳过**，不记成失败（目录里有张 png 不是错误）。
- 并发闸门：`concurrency` 默认 4，用 `cursor++` 同步递增分配下标。
- `continueOnError: false` 时遇到失败就关闸，后续不再处理。

## How to get to it (user POV)

```powershell
vpx ./examples/01-ingest-directory.ts
```

## Driving it with vpx

```powershell
vpx ./examples/01-ingest-directory.ts
```

实测输出要点（`data/samples` 递归共 20 个文件 = 顶层 18 + `src/` 下 2 个 `.ts`）。

其中 `unsupported.png` 被 `listFiles` 静默过滤（不记失败），`empty.txt` 是真失败：

```
摄取：18 个文件成功，90 块，1 个失败
```

各格式块数应逐一核对，任何一个变了都说明对应加载器或切分改了。

## 什么状态算它真的工作

| 检查                              | 期望值（实测）                          |
| --------------------------------- | --------------------------------------- |
| `data/samples` 递归文件总数       | **20**                                  |
| 进入摄取的候选文件数（20 去 png） | **19**                                  |
| 总块数                            | **90**                                  |
| 成功 / 失败                       | **18 / 1**                              |
| 唯一失败                          | `empty.txt` — `文件里没有可提取的文本`  |
| `unsupported.png`                 | 不出现在结果里（被 `listFiles` 过滤掉） |

## Gotchas

- **`continueOnError: false` 时，返回数组无空洞。** 闸门关死后剩下的下标会被显式填成
  `ok:false` + reason `批量摄取已因前面的失败提前中止，此文件未处理`。
  实测（`concurrency:1`，19 个候选）：`ok=6`、真失败 1、未处理 12，**空洞 0**。
  区分"真失败"和"未处理"靠 reason 里是否含 `提前中止`——两者都是 `ok:false`，
  但前者是文件本身的问题，后者是没跑过。
  > 2026-11-03 之前这里留下 `undefined` 空洞，遍历时直接抛
  > `Cannot read properties of undefined`。如果你在老分支上看到空洞，就是这个已修的缺陷。
- 块数 90 与 `vp run eval` 里打印的 `摄取：90 块（1 个文件跳过）` 必须一致。
  两处不一致说明你改了过滤规则（`supportedExtensions`）。
- `listFiles` 用扩展名白名单，所以**新增格式必须先改 `registry.ts`**，否则文件被静默跳过，
  不报错、不进结果——看起来像"目录里没这个文件"。
