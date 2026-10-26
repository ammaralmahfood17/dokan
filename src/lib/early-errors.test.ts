import { describe, expect, it } from "vitest";
import {
  __resetEarlyErrors,
  installEarlyErrorQueue,
  takeEarlyErrors,
} from "./early-errors";

function fakeWindow() {
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  return {
    addEventListener: (type: string, fn: (e: unknown) => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    fire: (type: string, event: unknown) =>
      (listeners.get(type) ?? []).forEach((fn) => fn(event)),
  };
}

describe("early error queue", () => {
  it("captures window errors thrown before Sentry boots", () => {
    __resetEarlyErrors();
    const w = fakeWindow();
    installEarlyErrorQueue(w as unknown as Window);

    w.fire("error", { message: "boom", error: new Error("boom") });

    const [first] = takeEarlyErrors();
    expect(first.message).toBe("boom");
    expect(first.kind).toBe("error");
  });

  it("captures unhandled rejections too — the common async-crash case", () => {
    __resetEarlyErrors();
    const w = fakeWindow();
    installEarlyErrorQueue(w as unknown as Window);

    w.fire("unhandledrejection", { reason: new Error("async boom") });

    expect(takeEarlyErrors()[0]).toMatchObject({
      message: "async boom",
      kind: "rejection",
    });
  });

  it("drains once, so a late flush cannot double-report", () => {
    __resetEarlyErrors();
    const w = fakeWindow();
    installEarlyErrorQueue(w as unknown as Window);
    w.fire("error", { message: "once", error: new Error("once") });

    expect(takeEarlyErrors()).toHaveLength(1);
    expect(takeEarlyErrors()).toHaveLength(0);
  });

  it("caps the queue so a crash loop cannot flood Sentry", () => {
    __resetEarlyErrors();
    const w = fakeWindow();
    installEarlyErrorQueue(w as unknown as Window);
    for (let i = 0; i < 100; i++)
      w.fire("error", { message: `e${i}`, error: new Error(`e${i}`) });

    expect(takeEarlyErrors()).toHaveLength(25);
  });
});
