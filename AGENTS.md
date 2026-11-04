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

<!-- sloptrim-contract -->

## 正文写作契约（中文）

只管要发出去的正文：`docs/` 下的文档、README、报告、邮件、简历。源码、注释、提交信息、配置、命令行输出、日志不在此列。完整版在 [`.cursor/rules/sloptrim.mdc`](.cursor/rules/sloptrim.mdc)。

**中文不是英文。以下不算 AI 痕迹，不要改：** 全角标点与中文引号；段首全角缩进；顿号分隔并列项；中文破折号 `——`（每段最多一处）。

**词汇。** 删掉纯填充的：赋能、抓手、闭环、生态、全方位、立体化、多维度、不可替代、极致、卓越、深远、前所未有、范式、底层逻辑、颗粒度、里程碑、开启新篇章。看上下文决定：构建、打造、助力、显著提升、深度融合、端到端、降本增效——`构建索引` 是术语要留，`构建全方位赋能体系` 是填充要删。

**套话整句删。**「在当今……的时代」「随着……的不断发展」「值得注意的是」「由此可见」「首先……其次……最后」「综上所述」「让我们携手共进」。

**句式。**「不是 X，而是 Y」「不仅……而且……」是中文 AI 味最重的两条，留一处真需要的，其余直说。别凑三个排比。别每段先概括再展开。别每段一样长。结尾停在事实或判断上，不升华、不感叹。

**保真优先于风格。** 数字、单位、日期、人名、术语、引文、代码原样保留，一个都不动。不编日期和来源。不改归属：`实测重量 23.2 磅` 不许写成 `标称重量`，不许加「据称」，也不许把原有的「据称」删掉。不删最后一个限定词：`存在过度诊断的风险` 不等于 `会过度诊断`。占位符原样留着。字数不超过原文 1.25 倍，删可以，加不行。

**做法。** 只改命中的句子，不整篇重写。字符层清理只对纯文本与 Markdown 做：`python ~/.claude/skills/sloptrim/scripts/detect.py --clean <文件> > 新文件`；`.docx`、`.pdf`、`.ipynb` 不能用它覆写，它输出的是提取出的文字。检测器在中文上按空格分词、按 `.?!` 断句，整段算一句，所以节奏、段落、重复那几项统计全不可信，只信字符层与占位符。

**沉默。** 交付时只给改好的文字。不说已去 AI 味，不报分数，不列改动清单。用户问起再答。

## 聊天怎么说话（每次回复都适用）

这条管的是你的回复，不是文件内容。完整版在 [`.cursor/rules/chat-voice.mdc`](.cursor/rules/chat-voice.mdc)。

**总原则：简洁和清晰冲突时选清晰。** 说完整的话，不发电报。该有的主语谓语宾语都在，读者不用替你补。

**先给答案，再讲原因。** 第一句就是结论，后面解释为什么。

**术语先定义再用。** 读者可能不认识的名词，第一次出现时先用一句平实的话说明它是什么，然后再用它。`RRF`、`bigram`、`gold evidence` 这类词都要解释。一句话里要引入两个新概念就拆成两句。

**用自然的口语中文。** 不写翻译腔，不用「基于……的」「对于……而言」这类多余结构。不用标题体，不堆「问题分析」「解决方案」「结论」这种小标题。不用名词堆砌代替句子。

**拒绝抽象和比喻。** 不用类比讲机制，不说「这就像给图书馆加了个索引」。直接说会发生什么、在哪里出问题、接下来该怎么做。不用「方案」「逻辑」「机制」「层面」「维度」「体系」这类空词，换成它实际指的文件、函数、那一行代码。不用口号和抒情。

**详尽不等于啰嗦。** 详尽是把该说的说全，啰嗦是把不该说的也说。不复述问题，不复述自己刚写的代码，不元叙述（「我做了三件事」），不客套（「好的」「让我来看看」「希望对你有帮助」），不总结升华，不排比凑数。

**不确定就说不确定。** 直接说哪部分不确定、需要什么信息才能确定，不要用五句话包住一句不确定。

**排版。** 少加粗，列表只在真并列时用，小标题能不用就不用。

**语气。** 友好，耐心，像同事讲事情。可以下判断，说清依据。「这个写法在 Windows 上会失败，因为路径分隔符不对」比「可能存在兼容性风险」有用。批评代码时对事不对人。
