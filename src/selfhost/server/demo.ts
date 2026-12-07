/**
 * Tech Radar self-hosted: demo data. A new installation starts once, on its first start, with the
 * hosted radar's look and its public technologies (demo-data.ts), so it is not empty. An
 * administrator removes those technologies in Server administration when starting their own data.
 * The same code runs on every deployment type (Docker Compose, Kubernetes, Helm, operator,
 * OpenShift, native, air-gapped): it lives in the app server, with the data built in.
 *
 * Rules: it runs once per database (selfhost.settings key "demo"), never after removal, a restore
 * or an update; the look is written only when no site settings were ever saved, and the
 * technologies only when the radar has none and no quadrants were saved.
 */
import { db, SERVICE_ROLE_SQL } from "./db";
import { DEMO_CATEGORIES, DEMO_ITEMS, DEMO_LOOK } from "./demo-data";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Tx = { unsafe: (q: string, p?: unknown[]) => Promise<any[]> };
/** One transaction: selfhost.settings as the login role, radar tables as the service role. */
const inTx = <T>(
  fn: (tx: Tx, asService: () => Promise<void>, asLogin: () => Promise<void>) => Promise<T>,
) =>
  db().begin((tx) => {
    const t = tx as unknown as Tx;
    return fn(
      t,
      async () => void (await t.unsafe(SERVICE_ROLE_SQL)),
      async () => void (await t.unsafe(`reset role`)),
    );
  }) as Promise<T>;

interface DemoState {
  seeded_at: string;
  look: boolean;
  ids: string[];
  removed_at?: string;
}

const LOCK = 727013;

const readState = async (tx: Tx) => {
  const [s] = await tx.unsafe(`select value from selfhost.settings where key = 'demo'`);
  return s ? ((s as any).value as DemoState) : null;
};

/** First start of a new installation: writes the hosted look and the demo technologies (once). */
export async function seedDemo(): Promise<void> {
  await inTx(async (tx, asService, asLogin) => {
    await tx.unsafe(`select pg_advisory_xact_lock(${LOCK})`);
    if (await readState(tx)) return;
    await asService();
    const config = await tx.unsafe(
      `select key from public.radar_config where key in ('settings', 'categories')`,
    );
    const has = new Set(config.map((r: any) => r.key as string));
    const [{ n }] = await tx.unsafe(`select count(*)::int as n from public.radar_items`);
    const look = !has.has("settings");
    const items = n === 0 && !has.has("categories");
    if (look)
      await tx.unsafe(
        `insert into public.radar_config(key, value) values ('settings', $1::jsonb)`,
        [JSON.stringify({ title: "Tech Radar", logo: "", ...DEMO_LOOK })],
      );
    const ids: string[] = [];
    if (items) {
      await tx.unsafe(
        `insert into public.radar_config(key, value) values ('categories', $1::jsonb)`,
        [JSON.stringify(DEMO_CATEGORIES)],
      );
      let sort = 0;
      for (const it of DEMO_ITEMS) {
        await tx.unsafe(
          `insert into public.radar_items(id, data, sort) values ($1, $2::jsonb, $3)`,
          [it.id, JSON.stringify({ ...it, history: [] }), sort++],
        );
        ids.push(it.id);
      }
    }
    await asLogin();
    const state: DemoState = { seeded_at: new Date().toISOString(), look, ids };
    await tx.unsafe(
      `insert into selfhost.settings(key, value, updated_at) values ('demo', $1::jsonb, now())`,
      [JSON.stringify(state)],
    );
    if (look || ids.length)
      console.log(
        `[selfhost] new installation: ${look ? "hosted look" : "own look kept"}, ${ids.length} demo technologies`,
      );
  });
}

/** Demo technologies still on the radar (for Server administration). */
export async function demoStatus(): Promise<{ count: number }> {
  return inTx(async (tx, asService) => {
    const ids = (await readState(tx))?.ids ?? [];
    if (!ids.length) return { count: 0 };
    await asService();
    const [{ n }] = await tx.unsafe(
      `select count(*)::int as n from public.radar_items where id = any($1::text[])`,
      [ids],
    );
    return { count: n as number };
  });
}

/** Removes the demo technologies (and only those); the look and quadrant names stay. */
export async function removeDemo(): Promise<{ removed: number }> {
  return inTx(async (tx, asService, asLogin) => {
    await tx.unsafe(`select pg_advisory_xact_lock(${LOCK})`);
    const ids = (await readState(tx))?.ids ?? [];
    let removed = 0;
    if (ids.length) {
      await asService();
      const gone = await tx.unsafe(
        `delete from public.radar_items where id = any($1::text[]) returning id`,
        [ids],
      );
      removed = gone.length;
      await asLogin();
      await tx.unsafe(
        `update selfhost.settings set value = value || $1::jsonb, updated_at = now() where key = 'demo'`,
        [JSON.stringify({ removed_at: new Date().toISOString() })],
      );
    }
    return { removed };
  });
}
