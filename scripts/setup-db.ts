/**
 * One-time setup of a NEW, EMPTY Supabase project for Tech Radar V2.
 *
 *   bun run setup:db                 Applies supabase/v2/schema.sql, then supabase/v2/data.sql.
 *   bun run setup:admin you@corp.com Confirms that (already signed-up) account and makes it the
 *                                    first administrator.
 *
 * Reads SUPABASE_DB_URL from .env: Supabase Dashboard → Connect → "Session pooler" URI, with your
 * database password filled in. The password stays on your machine; nothing is printed or stored.
 * Refuses to touch the original live project.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";

const LIVE_PROJECT_REF = "jcocjyqohtjxwtsoevws";
const root = join(import.meta.dir, "..");

function fail(message: string): never {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

const dbUrl = process.env["SUPABASE_DB_URL"]?.trim();
if (!dbUrl) fail("SUPABASE_DB_URL is empty in .env (Dashboard → Connect → Session pooler).");
if (dbUrl.includes(LIVE_PROJECT_REF))
  fail("This is the live project. V2 setup only runs on the new project.");
const projectRef = process.env["SUPABASE_PROJECT_ID"] ?? "";
if (projectRef && !dbUrl.includes(projectRef))
  fail(`SUPABASE_DB_URL does not belong to project ${projectRef} (SUPABASE_PROJECT_ID in .env).`);

const sql = postgres(dbUrl, {
  // Supabase requires TLS; a local rehearsal database does not offer it.
  ssl: /@(localhost|127\.0\.0\.1)[:/]/.test(dbUrl) ? false : "require",
  prepare: false,
  max: 1,
  connect_timeout: 30,
  onnotice: () => {},
});

async function setupDatabase() {
  const [{ exists }] = await sql<{ exists: boolean }[]>`
    select to_regclass('public.radar_items') is not null as exists`;
  if (exists) fail("The database already has the Tech Radar schema. Nothing was changed.");

  const schema = readFileSync(join(root, "supabase/v2/schema.sql"), "utf8");
  console.log("→ Creating schema (tables, functions, security rules)…");
  await sql.begin((tx) => tx.unsafe(schema));

  const dataFile = join(root, "supabase/v2/data.sql");
  if (existsSync(dataFile)) {
    console.log("→ Copying technologies and settings…");
    await sql.unsafe(readFileSync(dataFile, "utf8"));
  } else {
    console.log("! supabase/v2/data.sql not found — schema only, the radar starts empty.");
  }

  const [counts] = await sql<{ items: number; functions: number; policies: number }[]>`
    select (select count(*)::int from public.radar_items) as items,
           (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public') as functions,
           (select count(*)::int from pg_policies) as policies`;
  console.log(
    `✓ Done: ${counts!.items} technologies, ${counts!.functions} functions, ${counts!.policies} security policies.`,
  );
  console.log(
    "  Next: start the app (bun run dev), sign up, then run: bun run setup:admin <your email>",
  );
}

async function makeAdmin(email: string | undefined) {
  if (!email || !email.includes("@")) fail("Usage: bun run setup:admin you@example.com");
  const users = await sql<{ id: string }[]>`
    update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now())
    where lower(email) = lower(${email}) returning id`;
  if (!users.length)
    fail(`No account for ${email}. Sign up in the app first, then run this again.`);
  const userId = users[0]!.id;
  const [{ hasAdmin }] = await sql<{ hasAdmin: boolean }[]>`
    select exists (select 1 from public.user_roles where role = 'admin') as "hasAdmin"`;
  if (hasAdmin)
    fail("An administrator already exists. Grant further admins from Settings → Users.");
  await sql`select public.bootstrap_admin(${userId}::uuid, 'bootstrap')`;
  console.log(`✓ ${email} is now the administrator. Sign out and in again to see admin pages.`);
}

try {
  if (process.argv[2] === "admin") await makeAdmin(process.argv[3]);
  else await setupDatabase();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  await sql.end({ timeout: 5 });
}
