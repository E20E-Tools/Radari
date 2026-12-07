/**
 * Tech Radar self-hosted: the first-admin page (/setup). Open only until an administrator exists;
 * needs the one-time setup code that only the person who installed the server can read
 * (printed by the setup wizard, or `docker compose exec app node selfhost/scripts/setup-code.mjs`).
 */
import { timingSafeEqual } from "node:crypto";
import { adminExists, createFirstAdmin } from "./auth";
import { clientIp, sameSite } from "./http";
import { hit } from "./rate";
import { setupCode } from "./tokens";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(body: string, status = 200): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tech Radar — first administrator</title><meta name="robots" content="noindex">
<style>body{font:16px/1.5 system-ui,sans-serif;background:#0f172a;color:#e2e8f0;display:grid;place-items:center;min-height:100vh;margin:0}
main{background:#1e293b;padding:2rem;border-radius:12px;max-width:26rem;width:calc(100% - 2rem)}h1{font-size:1.4rem;margin-top:0}
label{display:block;margin:.9rem 0 .3rem;font-weight:600}input{width:100%;box-sizing:border-box;padding:.65rem;border-radius:8px;border:1px solid #475569;background:#0f172a;color:inherit;font:inherit}
button,a.btn{margin-top:1.3rem;width:100%;padding:.75rem;border:0;border-radius:8px;background:#38bdf8;color:#0f172a;font-weight:700;font:inherit;cursor:pointer;display:block;text-align:center;text-decoration:none}
.err{background:#7f1d1d;padding:.7rem;border-radius:8px}.hint{color:#94a3b8;font-size:.9rem}</style></head>
<body><main>${body}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      "x-frame-options": "DENY",
      // Not "no-referrer": with it, browsers send the form's POST with "Origin: null", which
      // sameSite() rightly refuses, so no first administrator could be created (found on
      // Docker Desktop, 1.0.10). "same-origin" still sends nothing to other sites.
      "referrer-policy": "same-origin",
    },
  });
}

function form(error = "", email = ""): Response {
  return page(
    `<h1>Create the first administrator</h1>
<p class="hint">Enter the setup code shown when the server was installed. This page closes for good once an administrator exists.</p>
${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<form method="post" autocomplete="off">
<label for="code">Setup code</label><input id="code" name="code" required autocomplete="one-time-code" spellcheck="false">
<label for="email">Your e-mail</label><input id="email" name="email" type="email" required value="${esc(email)}" autocomplete="username">
<label for="password">Password (8 or more characters)</label><input id="password" name="password" type="password" required minlength="8" maxlength="72" autocomplete="new-password">
<label for="confirm">Password again</label><input id="confirm" name="confirm" type="password" required minlength="8" maxlength="72" autocomplete="new-password">
<button type="submit">Create administrator</button></form>`,
    error ? 400 : 200,
  );
}

export async function setupPage(req: Request): Promise<Response> {
  if (await adminExists())
    return page(
      `<h1>Setup is complete</h1><p>An administrator already exists.</p><a class="btn" href="/auth">Sign in</a>`,
    );
  if (req.method === "GET") return form();
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  if (!sameSite(req)) return new Response("cross-site request refused", { status: 403 });
  if (!(await hit(`setup:${clientIp(req) ?? "?"}`, 10, 900)) || !(await hit("setup:all", 50, 900)))
    return form("Too many attempts. Wait 15 minutes and try again.");
  const f = new URLSearchParams(await req.text());
  const code = (f.get("code") ?? "").trim().toUpperCase();
  const email = (f.get("email") ?? "").trim().toLowerCase();
  const password = f.get("password") ?? "";
  const expect = Buffer.from(setupCode());
  const got = Buffer.from(code.padEnd(expect.length).slice(0, expect.length));
  if (!timingSafeEqual(expect, got) || code.length !== expect.length)
    return form("The setup code is not correct.", email);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    return form("Enter a valid e-mail address.", email);
  if (password !== f.get("confirm")) return form("The two passwords are different.", email);
  const r = await createFirstAdmin(email, password);
  if (!r.ok) return form(r.error ?? "Could not create the administrator.", email);
  return page(
    `<h1>Administrator created</h1><p>Sign in with <strong>${esc(email)}</strong>. You will be asked to set up a two-step sign-in code app on first sign-in if the security settings require it.</p><a class="btn" href="/auth">Sign in</a>`,
  );
}
