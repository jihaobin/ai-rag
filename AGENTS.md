<!--VITE PLUS START-->

# Using Vite+, the Unified Toolchain for the Web

This project is using Vite+, a unified toolchain built on top of Vite, Rolldown, Vitest, tsdown, Oxlint, Oxfmt, and Vite Task. Vite+ wraps runtime management, package management, and frontend tooling in a single global CLI called `vp`. Vite+ is distinct from Vite, and it invokes Vite through `vp dev` and `vp build`. Run `vp help` to print a list of commands and `vp <command> --help` for information about a specific command.

Docs are local at `node_modules/vite-plus/docs` or online at https://viteplus.dev/guide/.

## Built-in Commands vs Scripts

`vp <name>` runs a built-in command. `vp run <name>` runs a `package.json` script or a `vite.config.ts` task. Scripts cannot overwrite built-ins, so `vp dev` and `vp run dev` may do different things. Check `package.json` and `vite.config.ts` first, and run `vp run <name>` when the project defines a script or task with that name.

## Running Scripts

Run TypeScript and JavaScript files with `vpx <file>`, for example `vpx ./scripts/seed.ts --dry-run`. It handles enums, decorators, JSX, and tsconfig `paths`, so do not add `tsx` or `ts-node` to run scripts. `vpx --watch <file>` reruns the file when a file it uses changes, in place of `tsx watch`. `vp node <file>` runs plain Node.js.

## Tool Versions

Run `vp toolchain` to show versions and relationships in the active Vite+
release. Add a tool name to select part of the graph. For example, run
`vp toolchain vite`. Use `--global` to ignore the local `vite-plus` package. Use
`vp why <package>` to show the package-manager dependency graph.

## Review Checklist

- [ ] Run `vp install` after pulling remote changes and before getting started.
- [ ] Run `vp check` and `vp test` to format, lint, type check and test changes.
- [ ] Check if there are `vite.config.ts` tasks or `package.json` scripts necessary for validation, run via `vp run <script>`.
- [ ] If setup, runtime, or package-manager behavior looks wrong, run `vp env doctor` and include its output when asking for help.

<!--VITE PLUS END-->

## 项目上下文（每次会话必读）

这是一个从零构建的可插拔 RAG 模块，目标是让别的项目能直接 import。**开始任何工作前，先读 [`docs/plan-pluggable-rag.md`](docs/plan-pluggable-rag.md) 的进度表**，找到第一个未完成的单元，再读 [`docs/handoff.md`](docs/handoff.md) 补设计决策与实测数据。

几条容易踩的约定：

- `src/index.ts` 是用户自己的试验脚本，**不要改动**，也不纳入覆盖率统计。
- 新增依赖用 `vp add <name>`，不要用 npm。
- 改动后跑 `vp check` 与 `vp test`，两者都要全绿。
- 本项目的重要结论都经过实测，不要凭行业常识推翻：例如"混合检索一定更好"在本仓库的语料上已被证伪，实测最优是按查询类型路由。详见 `docs/handoff.md` 第四节。
- 这是一个带教项目。计划和 `docs/plan-pluggable-rag.md` 的"分工原则"点名属于用户写的部分，不要替用户写第一版设计或给可直接粘贴的完整实现，只提问、只审、只指出坏在哪。用户明确说"这次你直接写"时才例外。
