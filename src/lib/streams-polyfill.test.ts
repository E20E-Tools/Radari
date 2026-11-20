import { afterEach, describe, expect, it } from "vitest";

import { STREAMS_POLYFILL_SCRIPT } from "./streams-polyfill";

const globalScope = globalThis as {
  ByteLengthQueuingStrategy?: unknown;
};

const original = globalScope.ByteLengthQueuingStrategy;

afterEach(() => {
  if (original === undefined) {
    delete globalScope.ByteLengthQueuingStrategy;
  } else {
    Object.defineProperty(globalThis, "ByteLengthQueuingStrategy", {
      value: original,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }
});

let freshCounter = 0;
async function importPolyfillFresh() {
  // A unique query string makes the module body re-run in both bun and vitest.
  freshCounter += 1;
  await import(`./streams-polyfill.ts?fresh=${freshCounter}`);
}

describe("streams-polyfill", () => {
  it("defines ByteLengthQueuingStrategy when missing", async () => {
    delete globalScope.ByteLengthQueuingStrategy;
    await importPolyfillFresh();

    const Strategy = globalScope.ByteLengthQueuingStrategy as new (init: {
      highWaterMark: number;
    }) => { highWaterMark: number; size(chunk: ArrayBufferView): number };
    expect(typeof Strategy).toBe("function");

    const strategy = new Strategy({ highWaterMark: 0 });
    expect(strategy.highWaterMark).toBe(0);
    expect(strategy.size(new Uint8Array(7))).toBe(7);
  });

  it("inline head script defines a working strategy when missing", () => {
    delete globalScope.ByteLengthQueuingStrategy;

    new Function(STREAMS_POLYFILL_SCRIPT)();

    const Strategy = globalScope.ByteLengthQueuingStrategy as new (init: {
      highWaterMark: number;
    }) => { highWaterMark: number; size(chunk: ArrayBufferView): number };
    const strategy = new Strategy({ highWaterMark: 3 });
    expect(strategy.highWaterMark).toBe(3);
    expect(strategy.size(new Uint8Array(9))).toBe(9);
  });

  it("inline head script keeps a native implementation", () => {
    const sentinel = function Native() {};
    Object.defineProperty(globalThis, "ByteLengthQueuingStrategy", {
      value: sentinel,
      writable: true,
      enumerable: false,
      configurable: true,
    });

    new Function(STREAMS_POLYFILL_SCRIPT)();
    expect(globalScope.ByteLengthQueuingStrategy).toBe(sentinel);
  });

  it("does not override a native implementation", async () => {
    const sentinel = function Native() {};
    Object.defineProperty(globalThis, "ByteLengthQueuingStrategy", {
      value: sentinel,
      writable: true,
      enumerable: false,
      configurable: true,
    });
    await importPolyfillFresh();
    expect(globalScope.ByteLengthQueuingStrategy).toBe(sentinel);
  });
});
