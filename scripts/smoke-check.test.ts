import { expect, test } from "bun:test";
import { approvedSmokeOrigin, checkSmokePages } from "./smoke-check";

test("hosted smoke requires explicit approval and the exact approved HTTPS origin", () => {
  expect(() => approvedSmokeOrigin({ SMOKE_URL: "https://staging.example" })).toThrow(
    "smoke_approval_required",
  );
  expect(() =>
    approvedSmokeOrigin({
      SMOKE_APPROVED: "true",
      SMOKE_URL: "https://elsewhere.example",
      SMOKE_APPROVED_URL: "https://staging.example",
    }),
  ).toThrow("approved_staging_origin_required");
  expect(
    approvedSmokeOrigin({
      SMOKE_APPROVED: "true",
      SMOKE_URL: "https://staging.example",
      SMOKE_APPROVED_URL: "https://staging.example",
    }),
  ).toBe("https://staging.example");
});

test("smoke sends GET only, never tracking, and accepts the exact history redirect", async () => {
  const paths: string[] = [];
  const transport = (async (input, init) => {
    expect(init?.method).toBe("GET");
    expect(init?.redirect).toBe("manual");
    const path = new URL(String(input)).pathname;
    paths.push(path);
    return path === "/editions"
      ? new Response(null, { status: 302, headers: { Location: "/history" } })
      : new Response("<title>E20E Tools - Technology Radar</title>", {
          headers: { "content-type": "text/html" },
        });
  }) as typeof fetch;
  expect(await checkSmokePages("https://staging.example", transport)).toHaveLength(4);
  expect(paths).toEqual(["/", "/technologies", "/history", "/editions"]);
});

test("smoke refuses external redirects, login pages and server errors", async () => {
  for (const response of [
    new Response(null, { status: 302, headers: { Location: "https://elsewhere.example" } }),
    new Response("<title>Sign in</title>", { headers: { "content-type": "text/html" } }),
    new Response("unavailable", { status: 503 }),
  ]) {
    await expect(
      checkSmokePages("https://staging.example", (async () => response) as typeof fetch),
    ).rejects.toThrow();
  }
});
