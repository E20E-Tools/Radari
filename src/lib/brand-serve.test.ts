import { describe, expect, it } from "vitest";
import { serveBrandFile } from "./brand-serve";

const logs: string[] = [];
const log = {
  debug: (e: string) => logs.push(`debug:${e}`),
  error: (e: string) => logs.push(`error:${e}`),
};

describe("/brand file route", () => {
  it("rejects bad names without touching storage", async () => {
    let calls = 0;
    const res = await serveBrandFile(
      "../secret.png",
      async () => (calls++, { data: null, error: null }),
      log,
    );
    expect(res.status).toBe(404);
    expect(calls).toBe(0);
  });
  it("well-formed missing file: 404 with short cache, debug-level log only", async () => {
    logs.length = 0;
    const res = await serveBrandFile(
      "logo-12345678.png",
      async () => ({ data: null, error: new Error("Object not found: bucket internals") }),
      log,
    );
    expect(res.status).toBe(404);
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(await res.text()).toBe("Not found");
    expect(logs).toEqual(["debug:brand.not_found"]);
  });
  it("serves a found file with strict headers", async () => {
    const res = await serveBrandFile(
      "logo-12345678.webp",
      async () => ({ data: new Blob([new Uint8Array([1, 2])]), error: null }),
      log,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/webp");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });
  it("storage failure: generic 500, no details", async () => {
    const res = await serveBrandFile(
      "logo-12345678.png",
      async () => {
        throw new Error("db password x");
      },
      log,
    );
    expect(res.status).toBe(500);
    expect(await res.text()).toBe("Unavailable");
  });
});
