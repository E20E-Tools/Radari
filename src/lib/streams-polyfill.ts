/**
 * Polyfill for ByteLengthQueuingStrategy (Chrome 114+, Safari 16.4+).
 * TanStack Start's framed server-function transport constructs one at module
 * load, so older browsers crash with "ByteLengthQueuingStrategy is not
 * defined" before the app can render. This must be imported before any
 * module that touches the streams transport.
 */

/**
 * Inline head-script form of the same polyfill. The framed transport module
 * can evaluate before the router module graph reaches this file, so the root
 * route injects this string as an early (nonced) inline script that runs
 * before any module code. Keep both forms in sync.
 */
export const STREAMS_POLYFILL_SCRIPT = `(function(){if(typeof ByteLengthQueuingStrategy==="undefined"){var S=function(init){this.highWaterMark=init.highWaterMark;};S.prototype.size=function(chunk){return chunk.byteLength;};Object.defineProperty(globalThis,"ByteLengthQueuingStrategy",{value:S,writable:true,enumerable:false,configurable:true});}})();`;

type ByteLengthChunk = ArrayBufferView | ArrayBuffer;

interface QueuingStrategyInit {
  highWaterMark: number;
}

const globalScope = globalThis as {
  ByteLengthQueuingStrategy?: unknown;
};

if (typeof globalScope.ByteLengthQueuingStrategy === "undefined") {
  class ByteLengthQueuingStrategyPolyfill {
    readonly highWaterMark: number;

    constructor(init: QueuingStrategyInit) {
      this.highWaterMark = init.highWaterMark;
    }

    size(chunk: ByteLengthChunk): number {
      return chunk.byteLength;
    }
  }

  Object.defineProperty(globalThis, "ByteLengthQueuingStrategy", {
    value: ByteLengthQueuingStrategyPolyfill,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}
