import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  pack: {
    deps: {
      // tsdown <0.23 compatibility: resolve external dependency subpaths.
      // Remove to preserve subpath imports as written (the new default).
      // https://tsdown.dev/options/dependencies#deps-resolvedepsubpath
      resolveDepSubpath: true,
    },
    dts: {
      generator: "oxc",
    },
    exports: true,
  },
  lint: {
    options: {
      typeAware: true,
      typeCheck: true,
    },
    // data/samples 是生成出来的模拟语料，格式由生成脚本决定。
    // 让格式化器去改它，下次重新生成又会被覆盖，等于制造无意义的 diff。
    ignorePatterns: ["data/samples/**"],
  },
  fmt: {
    ignorePatterns: ["data/samples/**"],
  },
  test: {
    include: ["tests/**/*.test.ts"],
    // PPTX / PDF / ODT 冷缓存解析会超过 Vitest 默认的 5 秒。
    testTimeout: 30000,
    hookTimeout: 30000,
    coverage: {
      provider: "v8",
      reporter: ["text"],
      include: ["src/**"],
      // src/index.ts 是试验脚本，会真去连两个服务和读一个 docx，算进来等于让覆盖率跟网络挂钩。
      // 加载器是格式解析的薄封装，行覆盖率反映的是解析库的行为，不是我们的逻辑。
      // 评测脚本只被 scripts/eval 驱动，不归库的测试覆盖。
      exclude: ["src/index.ts", "src/eval/**", "src/ingest/loaders/**"],
      // 门槛是实测值向下取整，之后只升不降。
      // S0 建这套的时候是 77/60/70/79，S2 补了五条回归用例之后实测
      // 87.83/71.31/93.33/90.37，按计划抬到 87/71/93/90。
      // chunkers/code.ts 仍然只有 16.66%，那是还没写用例，不是回归。
      thresholds: {
        statements: 87,
        branches: 71,
        functions: 93,
        lines: 90,
      },
    },
  },
});
