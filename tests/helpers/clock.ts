import { onTestFinished, vi } from "vite-plus/test";

export interface FrozenClock {
  now(): number;
  advance(ms: number): number;
}

/** 必须在测试函数体内调用，onTestFinished 只能在那里恢复真实时钟。 */
export function frozenClock(start?: string | Date): FrozenClock {
  const pinned = new Date(start ?? "2026-01-01T00:00:00.000Z");
  vi.useFakeTimers({ now: pinned });
  onTestFinished(() => {
    vi.useRealTimers();
  });

  return {
    now() {
      return Date.now();
    },
    advance(ms: number) {
      vi.advanceTimersByTime(ms);
      return Date.now();
    },
  };
}
