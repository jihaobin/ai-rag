import { describe, expect, it } from "vite-plus/test";
import { frozenClock } from "./clock.ts";

describe("frozenClock", () => {
  it("停在指定起点，连续读取不变，advance 只移动给定的毫秒数", () => {
    const frozen = frozenClock();
    const start = Date.parse("2026-01-01T00:00:00.000Z");

    expect(new Date(frozen.now()).toISOString()).toBe("2026-01-01T00:00:00.000Z");
    expect(frozen.now()).toBe(frozen.now());

    const advanced = frozen.advance(1500);
    expect(advanced).toBe(start + 1500);
    expect(new Date().getTime()).toBe(advanced);
  });
});
