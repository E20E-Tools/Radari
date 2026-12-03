/**
 * Tech Radar self-hosted: the sign-in service (passwords, sessions with rotating refresh tokens,
 * TOTP two-step sign-in, password recovery links, and the service-role user administration the
 * app's server functions call). Passwords are bcrypt hashes made by pgcrypto in the database.
 */
import type { AuthReply } from "../client/transport";
import type { Caller } from "../shared/spec";
import { SERVICE_ROLE_SQL, asService, db } from "./db";
import { sendMail, mailConfigured } from "./mail";
import { hit } from "./rate";
import {
  ACCESS_TTL,
  base32,
  checkTotp,
  decodeJwt,
  decrypt,
  encrypt,
  randomToken,
  readSignedValue,
  sha256,
  signJwt,
  signValue,
  verifyAccessToken,
  type Claims,
} from "./tokens";
import { randomBytes } from "node:crypto";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const ok = (data: unknown, status = 200): AuthReply => ({ data, error: null, status });
const err = (status: number, error: string, code?: string): AuthReply => ({
  data: null,
  error,
  status,
  ...(code ? { code } : {}),
});

const REFRESH_DAYS = Number(process.env["SESSION_MAX_DAYS"] ?? 30);

export function siteUrl(): string {
  return (process.env["SITE_URL"] ?? "http://localhost:3000").replace(/\/+$/, "");
}

const USER_COLS = `u.id, u.aud, u.role, u.email, u.email_confirmed_at, u.invited_at, u.phone, u.last_sign_in_at,
  u.banned_until, u.raw_app_meta_data, u.raw_user_meta_data, u.created_at, u.updated_at, u.is_anonymous, u.deleted_at,
  coalesce((select json_agg(json_build_object('id', f.id, 'friendly_name', f.friendly_name, 'factor_type', f.factor_type,
    'status', f.status, 'created_at', f.created_at, 'updated_at', f.updated_at)) from auth.mfa_factors f where f.user_id = u.id), '[]') as factors`;

function userJson(u: Row) {
  const iso = (d: unknown) =>
    d instanceof Date ? d.toISOString() : ((d as string | null) ?? null);
  return {
    id: u["id"],
    aud: u["aud"] ?? "authenticated",
    role: u["role"] ?? "authenticated",
    email: u["email"],
    email_confirmed_at: iso(u["email_confirmed_at"]),
    confirmed_at: iso(u["email_confirmed_at"]),
    invited_at: iso(u["invited_at"]),
    phone: u["phone"] ?? "",
    last_sign_in_at: iso(u["last_sign_in_at"]),
    banned_until: iso(u["banned_until"]),
    app_metadata: u["raw_app_meta_data"] ?? {},
    user_metadata: u["raw_user_meta_data"] ?? {},
    identities: [],
    factors: (u["factors"] as Row[] | undefined)?.length ? u["factors"] : undefined,
    created_at: iso(u["created_at"]),
    updated_at: iso(u["updated_at"]),
    is_anonymous: false,
  };
}

async function loadUser(where: "id" | "email", value: string): Promise<Row | null> {
  const sql = db();
  const rows =
    where === "id"
      ? await sql.unsafe(
          `select ${USER_COLS} from auth.users u where u.id = $1::uuid and u.deleted_at is null`,
          [value],
        )
      : await sql.unsafe(
          `select ${USER_COLS} from auth.users u where lower(u.email) = lower($1) and u.deleted_at is null`,
          [value],
        );
  return (rows[0] as Row | undefined) ?? null;
}

const banned = (u: Row) => u["banned_until"] && new Date(u["banned_until"]).getTime() > Date.now();

async function audit(
  action: string,
  actor: string | null,
  ip: string | undefined,
  extra: Record<string, unknown> = {},
) {
  await db()
    .unsafe(`insert into auth.audit_log_entries(payload, ip_address) values ($1::json, $2)`, [
      JSON.stringify({ action, actor_id: actor, ...extra }),
      (ip ?? "").slice(0, 64),
    ])
    .catch(() => undefined);
}

async function issue(user: Row, sessionId: string, aal: "aal1" | "aal2", method: string) {
  const now = Math.floor(Date.now() / 1000);
  const claims: Claims = {
    sub: user["id"],
    role: "authenticated",
    aud: "authenticated",
    iss: `${siteUrl()}/auth/v1`,
    iat: now,
    exp: now + ACCESS_TTL,
    email: user["email"] ?? "",
    session_id: sessionId,
    aal,
    amr: [{ method, timestamp: now }],
    app_metadata: user["raw_app_meta_data"] ?? {},
    user_metadata: user["raw_user_meta_data"] ?? {},
    is_anonymous: false,
  };
  const refresh = randomToken(32);
  await db().unsafe(
    `insert into auth.refresh_tokens(token_hash, session_id) values ($1, $2::uuid)`,
    [sha256(refresh), sessionId],
  );
  return {
    access_token: signJwt(claims),
    refresh_token: refresh,
    token_type: "bearer",
    expires_in: ACCESS_TTL,
    expires_at: claims.exp,
    user: userJson(user),
  };
}

async function newSession(user: Row, method: string, meta: { ip?: string }) {
  const [s] = await db().unsafe(
    `insert into auth.sessions(user_id, aal, ip, not_after) values ($1::uuid, 'aal1', $2, now() + make_interval(days => $3::int)) returning id`,
    [user["id"], meta.ip ?? null, REFRESH_DAYS],
  );
  await db().unsafe(`update auth.users set last_sign_in_at = now() where id = $1::uuid`, [
    user["id"],
  ]);
  return issue(user, (s as Row)["id"], "aal1", method);
}

/** Token → live session and user (signed-out sessions and banned users are refused). */
async function sessionOf(token: string | undefined): Promise<{ claims: Claims; user: Row } | null> {
  if (!token) return null;
  const claims = await verifyAccessToken(token);
  if (!claims) return null;
  const s = await db().unsafe(
    `select 1 from auth.sessions where id = $1::uuid and user_id = $2::uuid`,
    [claims.session_id, claims.sub],
  );
  if (!s.length) return null;
  const user = await loadUser("id", claims.sub);
  if (!user || banned(user)) return null;
  return { claims, user };
}

async function hashPassword(pw: string): Promise<string> {
  const [r] = await db().unsafe(`select extensions.crypt($1, extensions.gen_salt('bf', 10)) as h`, [
    pw,
  ]);
  return (r as Row)["h"];
}

function passwordProblem(pw: unknown): string | null {
  if (typeof pw !== "string" || pw.length < 8) return "Password should be at least 8 characters.";
  if (pw.length > 72) return "Password should be at most 72 characters.";
  return null;
}

function safeRedirect(to: unknown, fallback: string): string {
  if (typeof to !== "string" || !to) return fallback;
  try {
    const u = new URL(to, siteUrl());
    return u.origin === new URL(siteUrl()).origin ? u.href : fallback;
  } catch {
    return fallback;
  }
}

async function oneTimeLink(user: Row, kind: "recovery" | "invite", redirectTo: unknown) {
  const token = randomToken(32);
  await db().unsafe(
    `insert into auth.one_time_tokens(token_hash, user_id, kind, expires_at) values ($1, $2::uuid, $3, now() + interval '1 hour')`,
    [sha256(token), user["id"], kind],
  );
  const to = safeRedirect(redirectTo, `${siteUrl()}/reset-password`);
  return `${siteUrl()}/_selfhost/v1/auth/verify?type=${kind}&token=${encodeURIComponent(token)}&redirect_to=${encodeURIComponent(to)}`;
}

/** GET /_selfhost/v1/auth/verify: a recovery or invitation link → a session in the URL fragment. */
export async function verifyLink(url: URL, ip?: string): Promise<Response> {
  const token = url.searchParams.get("token") ?? "";
  const to = safeRedirect(url.searchParams.get("redirect_to"), `${siteUrl()}/reset-password`);
  const [row] = await db().unsafe(
    `update auth.one_time_tokens set used_at = now() where token_hash = $1 and used_at is null and expires_at > now() returning user_id, kind`,
    [sha256(token)],
  );
  const fail = () =>
    Response.redirect(
      `${to}#error=access_denied&error_code=otp_expired&error_description=${encodeURIComponent("The link is invalid or has expired")}`,
      303,
    );
  if (!row) return fail();
  const user = await loadUser("id", (row as Row)["user_id"]);
  if (!user || banned(user)) return fail();
  await db().unsafe(
    `update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1::uuid`,
    [user["id"]],
  );
  const s = await newSession(
    user,
    (row as Row)["kind"] === "invite" ? "invite" : "recovery",
    ip ? { ip } : {},
  );
  await audit("user_recovery_requested_verified", user["id"], ip);
  const frag = new URLSearchParams({
    access_token: s.access_token,
    refresh_token: s.refresh_token,
    expires_in: String(s.expires_in),
    expires_at: String(s.expires_at),
    token_type: "bearer",
    type: (row as Row)["kind"] === "invite" ? "invite" : "recovery",
  });
  return new Response(null, {
    status: 303,
    headers: {
      location: `${to}#${frag}`,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
}

async function qrSvg(uri: string): Promise<string> {
  const QR = (await import("qrcode")).default;
  const svg = await QR.toString(uri, { type: "svg", margin: 1 });
  return `data:image/svg+xml;utf-8,${encodeURIComponent(svg)}`;
}

function issuer(): string {
  return process.env["MFA_ISSUER"] ?? new URL(siteUrl()).hostname;
}

// ------------------------------------------------------------------ dispatcher
export async function authOp(
  op: string,
  body: Record<string, unknown>,
  caller: Caller,
  meta: { ip?: string },
): Promise<AuthReply> {
  const token = caller.kind === "token" ? caller.token : undefined;
  const sql = db();
  switch (op) {
    case "token": {
      if (body["grant_type"] === "password") {
        const email = String(body["email"] ?? "").trim();
        const pw = String(body["password"] ?? "");
        if (
          !(await hit(`signin:ip:${meta.ip ?? "?"}`, 30, 300)) ||
          !(await hit(`signin:email:${email.toLowerCase()}`, 10, 300))
        )
          return err(
            429,
            "Too many sign-in attempts. Try again in a few minutes.",
            "over_request_rate_limit",
          );
        const [match] = await sql.unsafe(
          `select id from auth.users where lower(email) = lower($1) and deleted_at is null
             and encrypted_password is not null and encrypted_password = extensions.crypt($2, encrypted_password)`,
          [email, pw],
        );
        const user = match ? await loadUser("id", (match as Row)["id"]) : null;
        if (!user || banned(user)) {
          await audit("login_failed", user?.["id"] ?? null, meta.ip, {
            email_hash: sha256(email.toLowerCase()).slice(0, 16),
          });
          return err(400, "Invalid login credentials", "invalid_credentials");
        }
        if (!user["email_confirmed_at"])
          return err(400, "Email not confirmed", "email_not_confirmed");
        const s = await newSession(user, "password", meta);
        await audit("login", user["id"], meta.ip);
        return ok({ session: s });
      }
      if (body["grant_type"] === "refresh_token") {
        const rt = String(body["refresh_token"] ?? "");
        const [row] = await sql.unsafe(
          `update auth.refresh_tokens r set revoked = true from auth.sessions s
            where r.token_hash = $1 and not r.revoked and s.id = r.session_id and (s.not_after is null or s.not_after > now())
          returning s.id as session_id, s.user_id, s.aal`,
          [sha256(rt)],
        );
        if (!row) {
          // A revoked token used again: someone may hold a copy, so end that session.
          await sql.unsafe(
            `delete from auth.sessions where id in (select session_id from auth.refresh_tokens where token_hash = $1 and revoked and created_at < now() - interval '30 seconds')`,
            [sha256(rt)],
          );
          return err(
            400,
            "Invalid Refresh Token: Refresh Token Not Found",
            "refresh_token_not_found",
          );
        }
        const r = row as Row;
        const user = await loadUser("id", r["user_id"]);
        if (!user || banned(user)) return err(400, "Invalid Refresh Token", "user_banned");
        await sql.unsafe(`update auth.sessions set refreshed_at = now() where id = $1::uuid`, [
          r["session_id"],
        ]);
        return ok({
          session: await issue(
            user,
            r["session_id"],
            r["aal"] === "aal2" ? "aal2" : "aal1",
            "token_refresh",
          ),
        });
      }
      return err(400, "Unsupported grant type", "validation_failed");
    }
    case "user": {
      const s = await sessionOf(token);
      return s
        ? ok({ user: userJson(s.user) })
        : err(401, "Invalid JWT: session not found or expired", "session_not_found");
    }
    case "claims": {
      if (!token) return err(401, "Auth session missing!");
      const claims = await verifyAccessToken(token);
      if (!claims) return err(401, "Invalid JWT", "bad_jwt");
      const d = decodeJwt(token)!;
      return ok({ claims, header: d.header, signature: Array.from(d.signature) });
    }
    case "logout": {
      const claims = token ? await verifyAccessToken(token) : null;
      if (!claims) return ok({});
      const scope = body["scope"];
      if (scope === "local")
        await sql.unsafe(`delete from auth.sessions where id = $1::uuid`, [claims.session_id]);
      else if (scope === "others")
        await sql.unsafe(`delete from auth.sessions where user_id = $1::uuid and id <> $2::uuid`, [
          claims.sub,
          claims.session_id,
        ]);
      else await sql.unsafe(`delete from auth.sessions where user_id = $1::uuid`, [claims.sub]);
      await audit("logout", claims.sub, meta.ip);
      return ok({});
    }
    case "update": {
      const s = await sessionOf(token);
      if (!s) return err(401, "Auth session missing!", "session_not_found");
      const uid = s.claims.sub;
      if (body["password"] !== undefined) {
        const p = passwordProblem(body["password"]);
        if (p) return err(422, p, "weak_password");
        await sql.unsafe(
          `update auth.users set encrypted_password = $2, updated_at = now() where id = $1::uuid`,
          [uid, await hashPassword(String(body["password"]))],
        );
        await sql.unsafe(`delete from auth.sessions where user_id = $1::uuid and id <> $2::uuid`, [
          uid,
          s.claims.session_id,
        ]);
        await audit("user_updated_password", uid, meta.ip);
      }
      if (body["data"] && typeof body["data"] === "object")
        await sql.unsafe(
          `update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data,'{}') || $2::jsonb, updated_at = now() where id = $1::uuid`,
          [uid, JSON.stringify(body["data"])],
        );
      if (typeof body["email"] === "string")
        return err(422, "Email changes are made by an administrator", "email_change_disabled");
      return ok({ user: userJson((await loadUser("id", uid))!) });
    }
    case "recover": {
      const email = String(body["email"] ?? "").trim();
      if (
        !(await hit(`recover:ip:${meta.ip ?? "?"}`, 10, 3600)) ||
        !(await hit(`recover:email:${email.toLowerCase()}`, 3, 3600))
      )
        return ok({}); // never reveal whether the account exists
      const user = email ? await loadUser("email", email) : null;
      if (user && !banned(user) && mailConfigured()) {
        const link = await oneTimeLink(user, "recovery", body["redirect_to"]);
        await sql.unsafe(`update auth.users set recovery_sent_at = now() where id = $1::uuid`, [
          user["id"],
        ]);
        await sendMail({
          to: [user["email"]],
          subject: "Reset your Tech Radar password",
          text: `Someone asked to reset the password for this account.\n\nTo choose a new password, open this link within one hour:\n${link}\n\nIf you did not ask for this, ignore this message.`,
        }).catch((e) =>
          console.error("[selfhost] recovery mail failed:", e instanceof Error ? e.message : e),
        );
      }
      return ok({});
    }
    case "sso":
      return err(400, "Single sign-on is not configured on this server.", "sso_provider_not_found");

    // ---------------------------------------------------------------- MFA
    case "mfa/factors":
    case "mfa/aal":
    case "mfa/enroll":
    case "mfa/challenge":
    case "mfa/verify":
    case "mfa/unenroll":
      return mfa(op.slice(4), body, token, meta);
  }
  if (op.startsWith("admin/")) {
    if (caller.kind !== "service") return err(403, "User not allowed", "not_admin");
    return admin(op.slice(6), body);
  }
  return err(404, "Unknown auth operation");
}

async function mfa(
  op: string,
  body: Record<string, unknown>,
  token: string | undefined,
  meta: { ip?: string },
): Promise<AuthReply> {
  const s = await sessionOf(token);
  if (!s) return err(401, "Auth session missing!", "session_not_found");
  const sql = db();
  const uid = s.claims.sub;
  if (op === "factors") return ok({ factors: s.user["factors"] ?? [] });
  if (op === "aal") {
    const verified = ((s.user["factors"] ?? []) as Row[]).some((f) => f["status"] === "verified");
    return ok({
      currentLevel: s.claims.aal,
      nextLevel: verified ? "aal2" : s.claims.aal,
      currentAuthenticationMethods: s.claims.amr,
    });
  }
  if (op === "enroll") {
    await sql.unsafe(
      `delete from auth.mfa_factors where user_id = $1::uuid and status = 'unverified'`,
      [uid],
    );
    const secret = base32(randomBytes(20));
    const [f] = await sql.unsafe(
      `insert into auth.mfa_factors(user_id, friendly_name, factor_type, status, secret) values ($1::uuid, $2, 'totp', 'unverified', $3) returning id`,
      [
        uid,
        typeof body["friendly_name"] === "string" ? body["friendly_name"] : null,
        encrypt("totp", secret),
      ],
    );
    const label = encodeURIComponent(`${issuer()}:${s.user["email"] ?? uid}`);
    const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer())}&algorithm=SHA1&digits=6&period=30`;
    return ok({
      id: (f as Row)["id"],
      type: "totp",
      friendly_name: body["friendly_name"] ?? null,
      totp: { qr_code: await qrSvg(uri), secret, uri },
    });
  }
  if (op === "challenge") {
    const exp = Math.floor(Date.now() / 1000) + 300;
    return ok({
      id: signValue("mfa-challenge", { f: body["factor_id"], u: uid, s: s.claims.session_id, exp }),
      type: "totp",
      expires_at: exp,
    });
  }
  if (op === "verify") {
    const ch = readSignedValue<{ f: string; u: string; s: string; exp: number }>(
      "mfa-challenge",
      String(body["challenge_id"] ?? ""),
    );
    if (
      !ch ||
      ch.u !== uid ||
      ch.s !== s.claims.session_id ||
      ch.f !== body["factor_id"] ||
      ch.exp * 1000 < Date.now()
    )
      return err(422, "Challenge expired or invalid", "mfa_challenge_expired");
    if (!(await hit(`mfa:${uid}`, 10, 300)))
      return err(429, "Too many attempts. Try again later.", "over_request_rate_limit");
    const [f] = await sql.unsafe(
      `select id, secret, last_used_step from auth.mfa_factors where id = $1::uuid and user_id = $2::uuid`,
      [ch.f, uid],
    );
    if (!f) return err(404, "Factor not found", "mfa_factor_not_found");
    const step = checkTotp(
      decrypt("totp", (f as Row)["secret"]),
      String(body["code"] ?? "").trim(),
    );
    const last = (f as Row)["last_used_step"];
    if (step === null || (last !== null && BigInt(step) <= BigInt(last))) {
      await audit("mfa_verification_failed", uid, meta.ip);
      return err(422, "Invalid TOTP code entered", "mfa_verification_failed");
    }
    await sql.unsafe(
      `update auth.mfa_factors set status = 'verified', last_used_step = $2, updated_at = now() where id = $1::uuid`,
      [ch.f, step],
    );
    await sql.unsafe(
      `update auth.sessions set aal = 'aal2', factor_id = $2::uuid, updated_at = now() where id = $1::uuid`,
      [s.claims.session_id, ch.f],
    );
    await sql.unsafe(`update auth.refresh_tokens set revoked = true where session_id = $1::uuid`, [
      s.claims.session_id,
    ]);
    await audit("mfa_verified", uid, meta.ip);
    const user = (await loadUser("id", uid))!;
    return ok({ session: await issue(user, s.claims.session_id, "aal2", "totp") });
  }
  if (op === "unenroll") {
    const [f] = await sql.unsafe(
      `select status from auth.mfa_factors where id = $1::uuid and user_id = $2::uuid`,
      [String(body["factor_id"]), uid],
    );
    if (!f) return err(404, "Factor not found", "mfa_factor_not_found");
    if ((f as Row)["status"] === "verified" && s.claims.aal !== "aal2")
      return err(403, "AAL2 required to unenroll verified factor", "insufficient_aal");
    await sql.unsafe(`delete from auth.mfa_factors where id = $1::uuid`, [
      String(body["factor_id"]),
    ]);
    return ok({ id: body["factor_id"] });
  }
  return err(404, "Unknown MFA operation");
}

function banUntil(duration: unknown): string | null | undefined {
  if (duration === undefined) return undefined;
  if (duration === "none" || duration === null) return null;
  const m = /^(\d+)h$/.exec(String(duration));
  if (!m) return undefined;
  return new Date(Date.now() + Number(m[1]) * 3_600_000).toISOString();
}

async function admin(op: string, body: Record<string, unknown>): Promise<AuthReply> {
  const sql = db();
  const id = typeof body["id"] === "string" ? body["id"] : "";
  const uuidOk = /^[0-9a-f-]{36}$/i.test(id);
  switch (op) {
    case "get": {
      const u = uuidOk ? await loadUser("id", id) : null;
      return u ? ok({ user: userJson(u) }) : err(404, "User not found", "user_not_found");
    }
    case "list": {
      const per = Math.min(1000, Math.max(1, Number(body["per_page"] ?? 50)));
      const page = Math.max(1, Number(body["page"] ?? 1));
      const rows = await sql.unsafe(
        `select ${USER_COLS} from auth.users u where u.deleted_at is null order by u.created_at, u.id limit $1 offset $2`,
        [per, (page - 1) * per],
      );
      const [{ n }] = (await sql.unsafe(
        `select count(*)::int as n from auth.users where deleted_at is null`,
      )) as unknown as [{ n: number }];
      return ok({
        users: (rows as Row[]).map(userJson),
        aud: "authenticated",
        total: n,
        nextPage: page * per < n ? page + 1 : null,
        lastPage: Math.ceil(n / per),
      });
    }
    case "create":
    case "invite": {
      const email = String(body["email"] ?? "")
        .trim()
        .toLowerCase();
      if (!/^[^@\s]+@[^@\s]+$/.test(email))
        return err(400, "Unable to validate email address: invalid format", "validation_failed");
      if (await loadUser("email", email))
        return err(
          422,
          "A user with this email address has already been registered",
          "email_exists",
        );
      let hash: string | null = null;
      if (body["password"] !== undefined) {
        const p = passwordProblem(body["password"]);
        if (p) return err(422, p, "weak_password");
        hash = await hashPassword(String(body["password"]));
      }
      const meta = (body["user_metadata"] ?? body["data"] ?? {}) as object;
      const app = {
        provider: "email",
        providers: ["email"],
        ...((body["app_metadata"] ?? {}) as object),
      };
      const [u] = await sql.unsafe(
        `insert into auth.users(email, encrypted_password, email_confirmed_at, invited_at, raw_user_meta_data, raw_app_meta_data)
         values ($1, $2, case when $3 then now() end, case when $4 then now() end, $5::jsonb, $6::jsonb) returning id`,
        [
          email,
          hash,
          body["email_confirm"] === true,
          op === "invite",
          JSON.stringify(meta),
          JSON.stringify(app),
        ],
      );
      const user = (await loadUser("id", (u as Row)["id"]))!;
      if (op === "invite" && mailConfigured()) {
        const link = await oneTimeLink(user, "invite", body["redirect_to"]);
        await sendMail({
          to: [email],
          subject: "You have been invited to Tech Radar",
          text: `You have been invited to Tech Radar.\n\nOpen this link within one hour to choose your password:\n${link}\n`,
        }).catch(() => undefined);
      }
      return ok({ user: userJson(user) });
    }
    case "update": {
      if (!uuidOk || !(await loadUser("id", id)))
        return err(404, "User not found", "user_not_found");
      if (body["password"] !== undefined) {
        const p = passwordProblem(body["password"]);
        if (p) return err(422, p, "weak_password");
        await sql.unsafe(`update auth.users set encrypted_password = $2 where id = $1::uuid`, [
          id,
          await hashPassword(String(body["password"])),
        ]);
      }
      const ban = banUntil(body["ban_duration"]);
      if (ban !== undefined) {
        await sql.unsafe(
          `update auth.users set banned_until = $2::timestamptz where id = $1::uuid`,
          [id, ban],
        );
        if (ban) await sql.unsafe(`delete from auth.sessions where user_id = $1::uuid`, [id]);
      }
      if (typeof body["email"] === "string")
        await sql.unsafe(`update auth.users set email = lower($2) where id = $1::uuid`, [
          id,
          String(body["email"]),
        ]);
      if (body["email_confirm"] === true)
        await sql.unsafe(
          `update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where id = $1::uuid`,
          [id],
        );
      if (body["user_metadata"] && typeof body["user_metadata"] === "object")
        await sql.unsafe(
          `update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data,'{}') || $2::jsonb where id = $1::uuid`,
          [id, JSON.stringify(body["user_metadata"])],
        );
      if (body["app_metadata"] && typeof body["app_metadata"] === "object")
        await sql.unsafe(
          `update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data,'{}') || $2::jsonb where id = $1::uuid`,
          [id, JSON.stringify(body["app_metadata"])],
        );
      await sql.unsafe(`update auth.users set updated_at = now() where id = $1::uuid`, [id]);
      return ok({ user: userJson((await loadUser("id", id))!) });
    }
    case "delete": {
      if (!uuidOk) return err(404, "User not found", "user_not_found");
      const r = body["soft"]
        ? await sql.unsafe(
            `update auth.users set deleted_at = now(), email = null, encrypted_password = null where id = $1::uuid returning id`,
            [id],
          )
        : await sql.unsafe(`delete from auth.users where id = $1::uuid returning id`, [id]);
      return r.length ? ok({ user: null }) : err(404, "User not found", "user_not_found");
    }
    case "generate_link": {
      const user = await loadUser("email", String(body["email"] ?? ""));
      if (!user) return err(404, "User not found", "user_not_found");
      const link = await oneTimeLink(
        user,
        body["type"] === "invite" ? "invite" : "recovery",
        body["redirect_to"],
      );
      return ok({
        user: userJson(user),
        properties: { action_link: link, verification_type: body["type"] },
      });
    }
  }
  return err(404, "Unknown admin operation");
}

/** First-admin page: creates the account and gives it the administrator role (once). */
export async function createFirstAdmin(
  email: string,
  password: string,
): Promise<{ ok: boolean; error?: string }> {
  const p = passwordProblem(password);
  if (p) return { ok: false, error: p };
  const sql = db();
  return sql.begin(async (tx) => {
    await tx.unsafe(`select pg_advisory_xact_lock(727012)`);
    if (await adminExists()) return { ok: false, error: "An administrator already exists." };
    const existing = await tx.unsafe(`select id from auth.users where lower(email) = lower($1)`, [
      email,
    ]);
    let id: string;
    if (existing.length) {
      id = (existing[0] as Row)["id"];
      await tx.unsafe(
        `update auth.users set encrypted_password = $2, email_confirmed_at = coalesce(email_confirmed_at, now()), banned_until = null where id = $1::uuid`,
        [id, await hashPassword(password)],
      );
    } else {
      const [u] = await tx.unsafe(
        `insert into auth.users(email, encrypted_password, email_confirmed_at) values (lower($1), $2, now()) returning id`,
        [email, await hashPassword(password)],
      );
      id = (u as Row)["id"];
    }
    await tx.unsafe(`insert into auth.audit_log_entries(payload) values ($1::json)`, [
      JSON.stringify({ action: "selfhost_first_admin", actor_id: id }),
    ]);
    // The role grant itself runs as the service role (bootstrap_admin checks it).
    await tx.unsafe(SERVICE_ROLE_SQL);
    await tx.unsafe(`select public.bootstrap_admin($1::uuid, 'bootstrap')`, [id]);
    return { ok: true };
  }) as Promise<{ ok: boolean; error?: string }>;
}

export async function adminExists(): Promise<boolean> {
  const [r] = await asService((tx) =>
    tx.unsafe(`select exists(select 1 from public.user_roles where role = 'admin') as has`),
  );
  return !!(r as Row)["has"];
}
