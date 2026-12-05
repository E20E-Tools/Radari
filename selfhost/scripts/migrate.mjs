#!/usr/bin/env node
// Brings the database up to date before the app starts. Safe to run on every start.
//   1. bootstrap (roles, sign-in tables, file records, realtime publication)
//   2. a new database loads the upstream schema snapshot and its reference rows
//   3. upstream migrations not applied yet, in order, each in its own transaction
//   4. post-migrate (grants, buckets, realtime triggers, operations tables)
//   5. this edition's own migrations (selfhost/db/migrations)
// Connection: DATABASE_OWNER_URL (the database owner). The app's login role comes from
// DATABASE_URL and is created or given its password here.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { databaseEnv } from "./lib.mjs";

const root = process.env.SELFHOST_ROOT || join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const log = (m) => console.log(`[migrate] ${m}`);

/** The selfhost migration that already made upstream migration `f`, from selfhost/db/adopted.json. */
export function adoptedBy(f, adopted) {
  for (const [suffix, own] of Object.entries(adopted)) if (f.endsWith(suffix)) return own;
  return null;
}

/** Top-level statements of a migration starting where `re` matches (function bodies and comments ignored). */
function topLevelStatements(text, re) {
  const body = text.replace(/--[^\n]*/g, "").replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, "''");
  const out = [];
  for (const m of body.matchAll(re)) {
    // The statement ends at the first semicolon outside a quoted string.
    let quoted = false;
    for (let i = m.index; i < body.length; i++) {
      if (body[i] === "'") quoted = !quoted;
      else if (body[i] === ";" && !quoted) {
        out.push(body.slice(m.index, i + 1));
        break;
      }
    }
  }
  return out;
}

/**
 * INSERT/UPDATE statements that write one of `tables`. Used once, on a new database, to replay the
 * seed rows of migrations already contained in the schema snapshot.
 */
export function seedStatements(text, tables) {
  if (!tables.length) return [];
  const names = tables.map((t) => t.replace(/[^a-z_]/g, "")).join("|");
  return topLevelStatements(
    text,
    new RegExp(String.raw`\b(?:insert\s+into|update)\s+(?:public\.)?(?:${names})\b`, "gi"),
  );
}

/** DROP/CREATE POLICY statements on storage.objects (the snapshot holds the public schema only). */
export function storagePolicyStatements(text) {
  return topLevelStatements(text, /\b(?:drop|create)\s+policy\b/gi).filter((s) =>
    /\bon\s+storage\.objects\b/i.test(s),
  );
}

export function portableSnapshot(sql, serverVersionNum) {
  if (serverVersionNum >= 170000) return sql;
  // A snapshot dumped by PostgreSQL 17 on 16: drop the 17-only session setting and MAINTAIN privilege.
  return sql
    .split("\n")
    .flatMap((line) => {
      if (/^SET transaction_timeout\b/.test(line)) return [];
      const m = /^(GRANT|REVOKE) ([A-Z,]+) ON /.exec(line);
      if (!m || !m[2].split(",").includes("MAINTAIN")) return [line];
      const kept = m[2].split(",").filter((p) => p !== "MAINTAIN");
      return kept.length ? [line.replace(m[2], kept.join(","))] : [];
    })
    .join("\n");
}

export function appRoleFrom(url) {
  const u = new URL(url);
  return { user: decodeURIComponent(u.username), password: decodeURIComponent(u.password) };
}

function ident(name) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name)) throw new Error(`unsafe role name: ${name}`);
  return `"${name}"`;
}

async function waitFor(sql) {
  for (let i = 0; ; i++) {
    try {
      await sql`select 1`;
      return;
    } catch (e) {
      if (i >= 90) throw e;
      if (i % 10 === 0) log(`waiting for the database (${e.code || e.message})`);
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
}

export async function migrate({ ownerUrl, appUrl, quiet = false } = {}) {
  ownerUrl ||= process.env.DATABASE_OWNER_URL;
  appUrl ||= process.env.DATABASE_URL;
  if (!ownerUrl || !appUrl) throw new Error("DATABASE_OWNER_URL and DATABASE_URL are required");
  const sql = postgres(ownerUrl, {
    max: 1,
    onnotice: () => {},
    connect_timeout: 10,
    ssl: process.env.DATABASE_SSL === "require" ? "require" : false,
  });
  try {
    await waitFor(sql);
    const [{ v }] = await sql`select current_setting('server_version_num')::int as v`;
    if (v < 160000) throw new Error("PostgreSQL 16 or newer is required");
    // One migrator at a time (several app replicas may start together).
    await sql`select pg_advisory_lock(727011)`;
    await sql.unsafe(readFileSync(join(root, "selfhost/db/00-bootstrap.sql"), "utf8"));

    const app = appRoleFrom(appUrl);
    const role = ident(app.user);
    const exists = await sql`select 1 from pg_roles where rolname = ${app.user}`;
    const pw = app.password.replace(/'/g, "''");
    await sql.unsafe(
      exists.length
        ? `ALTER ROLE ${role} WITH LOGIN NOINHERIT PASSWORD '${pw}'`
        : `CREATE ROLE ${role} WITH LOGIN NOINHERIT PASSWORD '${pw}'`,
    );

    const baseline = JSON.parse(readFileSync(join(root, "selfhost/db/baseline.json"), "utf8"));
    const dir = join(root, "drizzle/migrations");
    const upstream = readdirSync(dir)
      .filter((f) => /^\d{4}_.+\.sql$/.test(f))
      .sort();
    const [{ fresh }] = await sql`select to_regclass('public.radar_items') is null as fresh`;
    if (fresh) {
      log(`new database: loading the schema snapshot (through migration ${baseline.through})`);
      const snap = portableSnapshot(readFileSync(join(root, baseline.snapshot), "utf8"), v);
      await sql.begin(async (tx) => {
        await tx.unsafe(snap);
        await tx.unsafe("SELECT pg_catalog.set_config('search_path', 'public', false)");
        await tx.unsafe(readFileSync(join(root, baseline.referenceData), "utf8"));
        // Seed rows the baseline migrations insert that the reference data does not carry
        // (settings singletons, default feature switches). Each runs in a savepoint; a statement
        // that no longer applies to the snapshot (for example a duplicate row) is skipped.
        let seeded = 0;
        for (const f of upstream.filter((f) => f.slice(0, 4) <= baseline.through)) {
          for (const stmt of seedStatements(
            readFileSync(join(dir, f), "utf8"),
            baseline.seedTables ?? [],
          )) {
            try {
              await tx.savepoint((sp) => sp.unsafe(stmt));
              seeded++;
            } catch {
              /* skipped: see comment above */
            }
          }
        }
        log(`seeded ${seeded} default rows from the baseline migrations`);
        let policies = 0;
        for (const f of upstream.filter((f) => f.slice(0, 4) <= baseline.through))
          for (const stmt of storagePolicyStatements(readFileSync(join(dir, f), "utf8"))) {
            await tx.unsafe(stmt);
            policies++;
          }
        log(`applied ${policies} file-storage policy statements from the baseline migrations`);
        // The app treats a service without a switch row as off. A new installation starts with
        // every switch the registry marks default-on, so the radar is usable at once; the
        // administrator changes them in Settings > System health > Features.
        const sw = await tx.unsafe(
          `insert into public.feature_flags(key, enabled, audience, reason)
           select key, default_on, 'everyone', 'Self-hosted installation default'
             from public.feature_registry where not core
           on conflict (key) do nothing`,
        );
        log(`set ${sw.count} feature switches to their registry defaults`);
        for (const f of upstream.filter((f) => f.slice(0, 4) <= baseline.through))
          await tx`insert into selfhost.migrations(name, source) values (${f}, 'baseline') on conflict do nothing`;
      });
      await sql.unsafe("SELECT pg_catalog.set_config('search_path', '\"$user\", public', false)");
    }

    const done = new Set((await sql`select name from selfhost.migrations`).map((r) => r.name));
    const adoptedFile = join(root, "selfhost/db/adopted.json");
    const adopted = existsSync(adoptedFile)
      ? (JSON.parse(readFileSync(adoptedFile, "utf8")).adopted ?? {})
      : {};
    let applied = 0;
    for (const f of upstream) {
      if (done.has(f)) continue;
      const own = adoptedBy(f, adopted);
      if (own && done.has(own)) {
        // This edition already made the same change (selfhost/db/adopted.json): record, do not run.
        await sql`insert into selfhost.migrations(name, source) values (${f}, 'adopted')`;
        if (!quiet) log(`recorded ${f} (already applied as ${own})`);
        continue;
      }
      const body = readFileSync(join(dir, f), "utf8");
      try {
        await sql.begin(async (tx) => {
          await tx.unsafe(body);
          await tx`insert into selfhost.migrations(name, source) values (${f}, 'upstream')`;
        });
      } catch (e) {
        throw new Error(`upstream migration ${f} failed: ${e.message}`);
      }
      await sql.unsafe("SELECT pg_catalog.set_config('search_path', '\"$user\", public', false)");
      applied++;
      if (!quiet) log(`applied ${f}`);
    }

    const post = readFileSync(join(root, "selfhost/db/90-post-migrate.sql"), "utf8").replaceAll(
      ":app_role",
      role,
    );
    await sql.unsafe(post);

    const own = join(root, "selfhost/db/migrations");
    if (existsSync(own)) {
      for (const f of readdirSync(own)
        .filter((f) => f.endsWith(".sql"))
        .sort()) {
        const name = `selfhost/${f}`;
        if (done.has(name)) continue;
        await sql.begin(async (tx) => {
          await tx.unsafe(readFileSync(join(own, f), "utf8").replaceAll(":app_role", role));
          await tx`insert into selfhost.migrations(name, source) values (${name}, 'selfhost')`;
        });
        applied++;
      }
    }
    const [{ n }] = await sql`select count(*)::int as n from selfhost.migrations`;
    log(`database ready (${n} migrations recorded, ${applied} applied now)`);
    await sql`select pg_advisory_unlock(727011)`;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("migrate.mjs")) {
  Object.assign(process.env, databaseEnv(process.env));
  migrate().catch((e) => {
    console.error(`[migrate] ${e.message}`);
    process.exit(1);
  });
}
