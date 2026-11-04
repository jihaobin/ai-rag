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
      // 门槛是 S0 的实测值向下取整，之后只升不降。
      // 现在 chunkers/code.ts 与 prose.ts 还没用例，这个数字因此偏低，是有意的起点。
      thresholds: {
        statements: 77,
        branches: 60,
        functions: 70,
        lines: 79,
      },
    },
  },
});
