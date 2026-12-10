#!/usr/bin/env node
// Tech Radar self-hosted: end-to-end smoke test against a running installation (CI and after an
// install or update). Read-only except for one job run and one manual backup request.
//   SMOKE_URL=http://localhost:3000 node selfhost/tests/smoke.mjs
// With SMOKE_ADMIN_FILE (a file with the administrator's e-mail and password on two lines) it also
// signs in and checks the signed-in paths. With SMOKE_SETUP=1 and APP_SECRET on a NEW installation it
// creates that administrator through /setup first and writes its e-mail and password to that file;
// on such a new installation it also checks the demo data and then removes it.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { setupCode } from "../scripts/lib.mjs";
import { JOBS } from "../scripts/jobs.mjs";

const base = (process.env.SMOKE_URL || "http://localhost:3000").replace(/\/+$/, "");
const v1 = `${base}/_selfhost/v1`;
const anon = {
  authorization: "Bearer selfhost-anon",
  apikey: "selfhost-anon",
  "content-type": "application/json",
  // As a browser on the site sends it: exercises the same-site check behind HTTPS.
  origin: base,
};
let failed = 0;
// A new installation this run sets up (no administrator file yet): demo data is checked and removed.
const fresh =
  process.env.SMOKE_SETUP === "1" &&
  !!process.env.SMOKE_ADMIN_FILE &&
  !existsSync(process.env.SMOKE_ADMIN_FILE);

async function check(name, fn) {
  try {
    const detail = await fn();
    console.log(`ok    ${name}${detail ? ` (${detail})` : ""}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e instanceof Error ? e.message : e}`);
  }
}
function expect(cond, msg) {
  if (!cond) throw new Error(msg);
}
const post = async (path, body, headers = anon) => {
  const r = await fetch(`${v1}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const text = await r.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  return { status: r.status, json };
};
const spec = (extra) => ({ kind: "select", schema: "public", filters: [], order: [], ...extra });

await check("health", async () => {
  const r = await fetch(`${v1}/health`);
  expect(r.ok, `HTTP ${r.status}`);
});
await check("home page renders", async () => {
  const r = await fetch(`${base}/`);
  expect(r.ok, `HTTP ${r.status}`);
  expect((await r.text()).includes("<html"), "no HTML");
});
await check("zero-argument function (anonymous)", async () => {
  const r = await post("/query", spec({ kind: "rpc", fn: "radar_config_public" }));
  expect(!r.json.error, JSON.stringify(r.json.error));
});
if (fresh) {
  // A new installation starts with the hosted look and demo technologies (src/selfhost/server/demo.ts).
  await check("new installation has the hosted look and demo data", async () => {
    let cfg, items;
    for (let i = 0; i < 20; i++) {
      cfg = await post("/query", spec({ kind: "rpc", fn: "radar_config_public" }));
      items = await post("/query", spec({ table: "radar_items_public", select: "id" }));
      if (Array.isArray(items.json.data) && items.json.data.length > 0) break;
      await new Promise((r) => setTimeout(r, 3000));
    }
    const settings = (cfg.json.data ?? []).find((r) => r.key === "settings")?.value ?? {};
    expect(settings.designTheme === "mission", `theme ${JSON.stringify(settings.designTheme)}`);
    const n = Array.isArray(items.json.data) ? items.json.data.length : 0;
    expect(n > 0, "no demo technologies");
    return `${n} technologies`;
  });
}
await check("anonymous cannot read admin tables", async () => {
  const r = await post("/query", spec({ table: "user_roles", select: "user_id" }));
  const rows = Array.isArray(r.json.data) ? r.json.data.length : 0;
  expect(rows === 0, `anonymous read ${rows} rows`);
});
await check("client-sent peer header is ignored", async () => {
  const r = await fetch(`${v1}/health`, {
    headers: { "x-selfhost-peer": "203.0.113.9", "cf-connecting-ip": "203.0.113.9" },
  });
  expect(r.ok, `HTTP ${r.status}`);
});
await check("unknown host gets no certificate approval", async () => {
  const r = await fetch(`${base}/_selfhost/tls/allowed?domain=not-this-site.example`);
  expect(r.status === 404, `HTTP ${r.status}`);
});
await check("jobs refuse a wrong secret", async () => {
  const r = await fetch(`${base}/api/public/jobs/health-checks`, {
    method: "POST",
    headers: { authorization: "Bearer wrong" },
  });
  expect(r.status === 401 || r.status === 403, `HTTP ${r.status}`);
});

const adminFile = process.env.SMOKE_ADMIN_FILE;
if (adminFile && process.env.SMOKE_SETUP === "1" && !existsSync(adminFile)) {
  await check("first administrator through /setup", async () => {
    const email = `admin-${Date.now()}@example.com`;
    const password = `Smoke-${Math.random().toString(36).slice(2)}-Aa1!`;
    const form = new URLSearchParams({
      code: setupCode(process.env.APP_SECRET),
      email,
      password,
      confirm: password,
    });
    // Send the Origin a browser would: a form posted from a page served with
    // "Referrer-Policy: no-referrer" carries "Origin: null" (Fetch standard), which the
    // site refuses. Node's fetch sends no Origin at all, which hid that in 1.0.10.
    const page = await fetch(`${base}/setup`);
    const policy = (page.headers.get("referrer-policy") ?? "").toLowerCase();
    await page.text();
    const origin = policy.split(",").pop().trim() === "no-referrer" ? "null" : new URL(base).origin;
    const r = await fetch(`${base}/setup`, {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin,
        "sec-fetch-site": "same-origin",
      },
      body: form,
    });
    const text = await r.text();
    expect(
      r.ok && text.includes("Administrator created"),
      `HTTP ${r.status} ${text
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .slice(0, 160)}`,
    );
    writeFileSync(adminFile, `${email}\n${password}\n`, { mode: 0o600 });
  });
}

if (adminFile && existsSync(adminFile)) {
  const [email, password] = readFileSync(adminFile, "utf8").trim().split(/\r?\n/);
  let auth;
  await check("administrator signs in", async () => {
    const r = await post("/auth/token", { grant_type: "password", email, password });
    const token = r.json.data?.session?.access_token;
    expect(token, `HTTP ${r.status} ${JSON.stringify(r.json.error ?? r.json).slice(0, 160)}`);
    auth = { ...anon, authorization: `Bearer ${token}` };
  });
  if (auth) {
    await check("function with JSON arguments", async () => {
      const r = await post(
        "/query",
        spec({
          kind: "rpc",
          fn: "is_active_admin",
          args: {
            _user_id: JSON.parse(Buffer.from(auth.authorization.split(".")[1], "base64url")).sub,
          },
        }),
        auth,
      );
      expect(r.json.data === true, `got ${JSON.stringify(r.json).slice(0, 160)}`);
    });
    await check("signed-in read with embed", async () => {
      const r = await post(
        "/query",
        spec({ table: "radar_items", select: "id,data,item_comments(id)", limit: 5 }),
        auth,
      );
      expect(Array.isArray(r.json.data), JSON.stringify(r.json).slice(0, 160));
      return `${r.json.data.length} items`;
    });
    await check("server administration status", async () => {
      const r = await post("/ops/status", {}, auth);
      expect(
        r.status === 200 && r.json.version,
        `HTTP ${r.status} ${JSON.stringify(r.json).slice(0, 160)}`,
      );
      expect(
        r.json.lastVerifiedBackup === null ||
          (typeof r.json.lastVerifiedBackup?.file === "string" &&
            Number.isFinite(Date.parse(r.json.lastVerifiedBackup?.restore_tested_at))),
        "status must expose the most recent verified backup, or null",
      );
      return `${r.json.platform}, ${r.json.backups.length} backups`;
    });
    if (fresh) {
      await check("administrator removes the demo data", async () => {
        const before = await post("/ops/status", {}, auth);
        const count = before.json.demo?.count ?? 0;
        expect(count > 0, `status shows ${count} demo technologies`);
        const refused = await post("/ops/demo-remove", { confirm: "no" }, auth);
        expect(refused.status === 400, `unconfirmed removal: HTTP ${refused.status}`);
        const r = await post("/ops/demo-remove", { confirm: "REMOVE" }, auth);
        expect(r.json.removed === count, `removed ${JSON.stringify(r.json)}`);
        const after = await post("/ops/status", {}, auth);
        expect((after.json.demo?.count ?? 0) === 0, "demo technologies still listed");
        const guests = await post("/query", spec({ table: "radar_items_public", select: "id" }));
        const left = Array.isArray(guests.json.data) ? guests.json.data.length : -1;
        expect(left === 0, `guests still see ${left} technologies`);
        return `${count} removed`;
      });
    }
  }
}

const secret = process.env.CRON_SECRET;
if (secret) {
  await check(`scheduled job runs (${JOBS[0].name})`, async () => {
    const r = await fetch(`${base}/api/public/jobs/${JOBS[0].name}`, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}` },
    });
    expect(r.ok, `HTTP ${r.status}`);
  });
}

console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
