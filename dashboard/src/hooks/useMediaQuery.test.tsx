import { act, renderHook } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { useMediaQuery } from "./useMediaQuery";

// A controllable matchMedia: tests flip `matches` and fire 'change'.
function mockMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  window.matchMedia = ((query: string) => ({
    get matches() {
      return matches;
    },
    media: query,
    addEventListener: (_: string, cb: () => void) => listeners.add(cb),
    removeEventListener: (_: string, cb: () => void) => listeners.delete(cb),
  })) as unknown as typeof window.matchMedia;
  return {
    set(next: boolean) {
      matches = next;
      listeners.forEach((cb) => cb());
    },
    listenerCount: () => listeners.size,
  };
}

describe("useMediaQuery", () => {
  it("returns the current match and follows changes", () => {
    const mq = mockMatchMedia(false);
    const { result, unmount } = renderHook(() =>
      useMediaQuery("(min-width: 1024px)"),
    );
    expect(result.current).toBe(false);
    act(() => mq.set(true));
    expect(result.current).toBe(true);
    act(() => mq.set(false));
    expect(result.current).toBe(false);
    unmount();
    expect(mq.listenerCount()).toBe(0);
  });
});
