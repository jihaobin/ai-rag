# 退化验证记录

每条回归用例都要证明它真的会红。做法是把对应的修复改坏，跑用例，记下它红在哪一句断言，然后还原源码。

下面五段都是实际执行过的输出，源码每次都已还原（`git diff --stat src/` 为空）。

## bug 1：PPTX 按页归组被去掉

改 `src/ingest/loaders/pptx.ts`，把 `bySlide` 归组换成"每个碎片各自成块"。

```
tests/regression/pptx-one-slide-one-chunk.test.ts
- Expected
+ Received

- 3
+ 12

 ? tests/regression/pptx-one-slide-one-chunk.test.ts:25:33
     25|     expect(result.value.chunks).toHaveLength(3);
```

三页切成 12 块，正是 bug 1 的原样（4 页 23 块）。

同一个文件还做过第二个退化：把 `metadata.slide` 写死成 `0`，红在 `expect(result.value.chunks[2]?.metadata.slide).toBe(3)`，报 `expected +0 to be 3`。这说明那三行 slide 断言不是摆设。

## bug 2：ODT 标题去重被去掉

改 `src/ingest/loaders/office.ts`，把 `dedupeHeading(group.lines, group.heading)` 换成 `group.lines.join("\n")`。

```
FAIL  tests/regression/office-heading-duplication.test.ts > ODT 块里不重复出现本节标题
AssertionError: expected [ '第一页标题', '甲要点一' ] to not include '第一页标题'
 ? tests/regression/office-heading-duplication.test.ts:27:25
     27|       expect(lines).not.toContain(heading);
```

同一个文件还做过第二个退化：把 ODT 的边界从 `heading` 改成 `page`。红在块数：

```
AssertionError: expected [ Document{ …(3) } ] to have a length of 3 but got 1
 ? tests/regression/office-heading-duplication.test.ts:24
     24|     expect(result.value.chunks).toHaveLength(3);
```

第二种坏法如果没写块数断言，`for` 循环只跑一次，测试会假绿。

## bug 3：RTF 与 ODP 加载器各返回空数组

分两次做，每次只改一个格式，确认另一条不受影响。

改 RTF 加载器为 `async () => []`：

```
FAIL  tests/regression/office-recall.test.ts > RTF 和 ODP 都能读出正文 > RTF 能读出正文
AssertionError: expected false to be true
 Tests  1 failed | 1 passed (2)
```

改 ODP 加载器为 `async () => []`：

```
FAIL  tests/regression/office-recall.test.ts > RTF 和 ODP 都能读出正文 > ODP 能读出正文
AssertionError: expected false to be true
 Tests  1 failed | 1 passed (2)
```

两次都是 `ok` 变 `false` 后 `expect(result.ok).toBe(true)` 先红，正是 bug 3 的症状"完全读不出文本"。

## bug 4：演示文稿的格式名硬编码回 pptx

改 `src/ingest/loaders/pptx.ts`，无视 `createDeckLoader(format)` 的参数，一律用 `"pptx"`。

```
FAIL  tests/regression/deck-format-label.test.ts > 演示文稿的格式标签 > ODP 入库后格式是 odp，不是 pptx
AssertionError: expected 'pptx' to be 'odp'
```

## bug 5：记录切分不再回退到正文找标识

改 `src/ingest/chunkers/records.ts`，`buildIdentifierPrefix` 只查 metadata，查不到就返回空串。

```
FAIL  tests/regression/long-record-identifier.test.ts > 超长记录的标识前缀 > 切碎后每一块都带着学号
AssertionError: expected '备注:' to contain '学号: 20260001'
```

切碎后的块只剩半截备注，看不出属于谁，正是 bug 5 的原样。

## bug 6 没有用例

`readBinary` 的循环依赖是结构性修复，不产生调用方能观察的行为差异。

我原本以为 `vp check` 能拦住循环依赖，实测不成立：造一对互相 `import` 的文件（`a.ts` 引 `b.ts` 的 `cycleB`，`b.ts` 引 `a.ts` 的 `usesB`），`vp check` 报 52 文件全绿。TypeScript 的 `import` 成环是合法的，只有运行时才可能出问题。所以这一条目前没有自动护栏。
