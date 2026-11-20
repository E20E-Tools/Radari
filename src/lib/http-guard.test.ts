import { describe, expect, test } from "bun:test";
import { fetchWithBudget, isTimeout } from "./ai-budget";
import { makeDohResolver, safeProviderFetch, EndpointRefused } from "./ai-endpoint";
import { fetchAdrRaw } from "./adr-fetch";
import { readSseStream } from "./assistant-stream";
import {
  fetchWithTimeout,
  readCappedText,
  sseData,
  StreamLimitError,
  validateJson,
} from "./http-guard";

const enc = new TextEncoder();

/** A body that emits `chunks` then stalls forever; records whether it was cancelled. */
function stallingBody(chunks: string[] = []) {
  const state = { cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
    },
    cancel() {
      state.cancelled = true;
    },
  });
  return { body, state };
}

const never = <T>() => new Promise<T>(() => {});

describe("fetchWithBudget deadline", () => {
  test("stalled DNS (run ignores the signal) still times out", async () => {
    const t0 = Date.now();
    let sig: AbortSignal | undefined;
    await expect(
      fetchWithBudget((s) => {
        sig = s;
        return never<Response>();
      }, 30),
    ).rejects.toBeDefined();
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(isTimeout(new Error("x"), sig)).toBe(true);
  });

  test("deadline covers the retry wait", async () => {
    let calls = 0;
    await expect(
      fetchWithBudget(
        async () => {
          calls++;
          return new Response("", { status: 503 });
        },
        30,
        () => never<void>(),
      ),
    ).rejects.toBeDefined();
    expect(calls).toBe(1);
  });

  test("previous body is cancelled before the retry", async () => {
    const first = stallingBody(["x"]);
    let n = 0;
    const { cancel } = await fetchWithBudget(
      async () => (n++ === 0 ? new Response(first.body, { status: 429 }) : new Response("ok")),
      1000,
      async () => {},
    );
    cancel();
    expect(first.state.cancelled).toBe(true);
  });

  test("cancel() aborts the request and cancels the response body", async () => {
    const b = stallingBody(["data: {}\n"]);
    const r = await fetchWithBudget(async () => new Response(b.body), 1000);
    r.cancel();
    expect(r.signal.aborted).toBe(true);
    expect(b.state.cancelled).toBe(true);
    // A cancel is not a timeout.
    expect(isTimeout(new Error("network"), r.signal)).toBe(false);
  });

  test("stalled body stream times out and the reader is cancelled", async () => {
    const b = stallingBody(['data: {"choices":[{"delta":{"content":"a"}}]}\n']);
    const r = await fetchWithBudget(async () => new Response(b.body), 40);
    try {
      await expect(readSseStream(r.res.body!, r.signal)).rejects.toBeDefined();
    } finally {
      r.cancel();
    }
    expect(b.state.cancelled).toBe(true);
  });

  test("timer is cleared when the initial run throws", async () => {
    const r = fetchWithBudget(async () => {
      throw new Error("boom");
    }, 50);
    await expect(r).rejects.toThrow("boom");
  });
});

describe("sseData limits", () => {
  test("huge single event is rejected and the reader cancelled", async () => {
    const b = stallingBody([`data: ${"x".repeat(5000)}`]);
    const it = sseData(b.body, { limits: { maxEventChars: 1000 } });
    await expect(it.next()).rejects.toBeInstanceOf(StreamLimitError);
    expect(b.state.cancelled).toBe(true);
  });

  test("raw byte cap is enforced", async () => {
    const b = stallingBody(Array.from({ length: 20 }, () => "data: 1\n"));
    const got: string[] = [];
    await expect(
      (async () => {
        for await (const p of sseData(b.body, { limits: { maxBytes: 40 } })) got.push(p);
      })(),
    ).rejects.toBeInstanceOf(StreamLimitError);
    expect(b.state.cancelled).toBe(true);
  });

  test("breaking on an output limit cancels the reader immediately", async () => {
    // The stream stalls after two events; without cancellation the reader would stay open.
    const b = stallingBody(["data: 1\n", "data: 2\n"]);
    for await (const p of sseData(b.body)) {
      if (p === "1") break;
    }
    expect(b.state.cancelled).toBe(true);
  });
});

describe("DNS-over-HTTPS", () => {
  test("resolver receives and honours the abort signal", async () => {
    const seen: (AbortSignal | undefined)[] = [];
    const fake = ((_u: string, init: RequestInit) => {
      seen.push(init.signal ?? undefined);
      return never<Response>();
    }) as unknown as typeof fetch;
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(new Error("timeout")), 20);
    await expect(
      makeDohResolver(fake, ["https://dns.example/q"])("x.test", ctl.signal),
    ).rejects.toBeDefined();
    expect(seen[0]).toBeDefined();
  });

  test("safeProviderFetch passes the deadline to DNS and times out on stalled DNS", async () => {
    let got: AbortSignal | undefined;
    const r = fetchWithBudget(
      (signal) =>
        safeProviderFetch("https://api.groq.com/openai/v1", "/x", { signal }, (_h, s) => {
          got = s;
          return never<string[]>();
        }),
      30,
    );
    await expect(r).rejects.not.toBeInstanceOf(EndpointRefused);
    expect(got).toBeDefined();
  });
});

describe("fetchAdrRaw", () => {
  const raw = "https://raw.githubusercontent.com/o/r/main/adr.md";
  const pub = async () => ["185.199.108.133"];
  test("redirects are rejected", async () => {
    const r = await fetchAdrRaw(raw, undefined, {
      resolve: pub,
      doFetch: (async () =>
        new Response("", { status: 302, headers: { location: "https://evil" } })) as never,
    });
    expect(r).toEqual({ ok: false, error: "redirect" });
  });
  test("stalled DNS times out", async () => {
    const r = await fetchAdrRaw(raw, undefined, { resolve: () => never(), timeoutMs: 30 });
    expect(r).toEqual({ ok: false, error: "timeout" });
  });
  test("stalled body times out and the stream is cancelled", async () => {
    const b = stallingBody(["# partial"]);
    const r = await fetchAdrRaw(raw, undefined, {
      resolve: pub,
      doFetch: (async () => new Response(b.body)) as never,
      timeoutMs: 40,
    });
    expect(r).toEqual({ ok: false, error: "timeout" });
    expect(b.state.cancelled).toBe(true);
  });
  test("400 KB limit is preserved", async () => {
    const r = await fetchAdrRaw(raw, undefined, {
      resolve: pub,
      doFetch: (async () => new Response("x".repeat(400_001))) as never,
    });
    expect(r).toEqual({ ok: false, error: "too_large" });
  });
  test("private addresses are refused", async () => {
    const r = await fetchAdrRaw(raw, undefined, { resolve: async () => ["10.0.0.1"] });
    expect(r).toEqual({ ok: false, error: "not_approved" });
  });
});

describe("other outbound helpers", () => {
  test("fetchWithTimeout aborts a stalled request", async () => {
    const t0 = Date.now();
    await expect(
      fetchWithTimeout("https://x.test", {}, 30, (() => never()) as never),
    ).rejects.toBeDefined();
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  test("readCappedText returns null past the cap and cancels", async () => {
    const b = stallingBody(["x".repeat(50)]);
    expect(await readCappedText(new Response(b.body), 10)).toBeNull();
    expect(b.state.cancelled).toBe(true);
  });
});

describe("validateJson", () => {
  const schema = {
    type: "object",
    additionalProperties: false,
    required: ["ring", "tags"],
    properties: {
      ring: { type: "string", enum: ["adopt", "hold"] },
      tags: { type: "array", items: { type: "string" } },
    },
  };
  test("accepts a matching value", () => {
    expect(validateJson({ ring: "adopt", tags: ["a"] }, schema)).toBeNull();
  });
  test("rejects wrong enum, missing keys, extra keys and wrong item types", () => {
    expect(validateJson({ ring: "nope", tags: [] }, schema)).not.toBeNull();
    expect(validateJson({ ring: "adopt" }, schema)).not.toBeNull();
    expect(validateJson({ ring: "adopt", tags: [], x: 1 }, schema)).not.toBeNull();
    expect(validateJson({ ring: "adopt", tags: [1] }, schema)).not.toBeNull();
    expect(validateJson("str", schema)).not.toBeNull();
  });
});
