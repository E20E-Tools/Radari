import { expect, test } from "bun:test";
import { loadViewer } from "./archy-viewer";
import { createArchyCleanup, voiceAllowed } from "./archy-voice";

test("registered viewer resolves on remount without waiting on a finished script", async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "customElements");
  Object.defineProperty(globalThis, "customElements", {
    configurable: true,
    value: { get: () => class {} },
  });
  try {
    await expect(loadViewer()).resolves.toBeUndefined();
  } finally {
    if (previous) Object.defineProperty(globalThis, "customElements", previous);
    else Reflect.deleteProperty(globalThis, "customElements");
  }
});
test("unmount clears timers and the pointer retry; cleanup is idempotent", () => {
  const scope = createArchyCleanup();
  let timers = 2,
    listeners = 1;
  scope.add(() => {
    timers--;
  });
  scope.add(() => {
    timers--;
  });
  scope.add(() => {
    listeners--;
  });
  scope.clear();
  scope.clear();
  expect(timers).toBe(0);
  expect(listeners).toBe(0);
});
test("muted, reduced-motion and assistant-focused greetings never speak", () => {
  expect(voiceAllowed(true, false, false)).toBe(false);
  expect(voiceAllowed(false, true, false)).toBe(false);
  expect(voiceAllowed(false, false, true)).toBe(false);
  expect(voiceAllowed(false, false, false)).toBe(true);
});
