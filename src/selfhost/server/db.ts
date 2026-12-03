/** Tech Radar self-hosted: the app's PostgreSQL connection pool (login role from DATABASE_URL). */
import postgres from "postgres";

type Sql = ReturnType<typeof postgres>;
let pool: Sql | undefined;

export function db(): Sql {
  if (!pool) {
    const url = process.env["DATABASE_URL"];
    if (!url) throw new Error("DATABASE_URL is not set");
    pool = postgres(url, {
      max: Number(process.env["DATABASE_POOL_SIZE"] ?? 15),
      idle_timeout: 60,
      connect_timeout: 15,
      onnotice: () => {},
      prepare: false,
      ssl: process.env["DATABASE_SSL"] === "require" ? "require" : false,
      // Dates and JSON stay as PostgreSQL text; the API returns JSON built in SQL.
      types: {
        bigint: postgres.BigInt,
        // JSON parameters are always sent as already-encoded text; the default would encode a
        // string a second time (turning '{"a":1}' into a JSON string literal).
        json: {
          to: 114,
          from: [114, 3802],
          serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)),
          parse: (x: string) => JSON.parse(x),
        },
      },
      connection: { application_name: "tech-radar" },
    });
  }
  return pool;
}

/** SQL that sets a transaction to the service role (the app login role holds no table rights itself). */
export const SERVICE_ROLE_SQL = `select set_config('role', 'service_role', true),
  set_config('request.jwt.claims', '{"role":"service_role"}', true),
  set_config('request.jwt.claim.role', 'service_role', true)`;

/** Runs `fn` in a transaction as the service role (bypasses RLS; for server-side checks only). */
export async function asService<T>(fn: (tx: { unsafe: Sql["unsafe"] }) => Promise<T>): Promise<T> {
  return db().begin(async (tx) => {
    await tx.unsafe(SERVICE_ROLE_SQL);
    return fn(tx as unknown as { unsafe: Sql["unsafe"] });
  }) as Promise<T>;
}

export type { Sql };
