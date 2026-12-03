/**
 * Tech Radar self-hosted: live row changes. One LISTEN connection per server receives
 * `selfhost_realtime` notifications (row keys only, from 90-post-migrate.sql triggers); each
 * subscriber's copy of the row is read again with that subscriber's role, so row-level security
 * decides what they receive. Delivered as server-sent events.
 */
import postgres from "postgres";
import type { Caller } from "../shared/spec";
import { asIdentity, identify, type Identity } from "./execute";
import { catalog } from "./catalog";
import { db } from "./db";
import { q } from "./compile";

interface Sub {
  event: string;
  schema: string;
  table: string;
  filter?: { col: string; value: string };
}
interface Client {
  who: Identity;
  subs: Sub[];
  send: (data: string) => void;
}

const clients = new Set<Client>();
let listening: Promise<void> | undefined;

function listen() {
  if (!listening) {
    const url = process.env["DATABASE_URL"]!;
    const conn = postgres(url, {
      max: 1,
      onnotice: () => {},
      ssl: process.env["DATABASE_SSL"] === "require" ? "require" : false,
    });
    listening = conn
      .listen("selfhost_realtime", (payload) => void dispatch(payload))
      .then(() => undefined);
    listening.catch((e) => {
      console.error("[selfhost] realtime listener failed:", e instanceof Error ? e.message : e);
      listening = undefined;
    });
  }
  return listening;
}

async function dispatch(raw: string) {
  let n: { schema: string; table: string; type: string; key: Record<string, unknown>; at: string };
  try {
    n = JSON.parse(raw);
  } catch {
    return;
  }
  for (const c of clients) {
    c.subs.forEach((s, idx) => {
      if (s.schema !== n.schema || s.table !== n.table) return;
      if (s.event !== "*" && s.event !== n.type) return;
      void deliver(c, idx, s, n).catch(() => undefined);
    });
  }
}

async function deliver(
  c: Client,
  idx: number,
  s: Sub,
  n: { schema: string; table: string; type: string; key: Record<string, unknown>; at: string },
) {
  const base = {
    schema: n.schema,
    table: n.table,
    commit_timestamp: n.at,
    eventType: n.type,
    errors: null,
  };
  if (n.type === "DELETE") {
    if (s.filter && String(n.key[s.filter.col] ?? "") !== s.filter.value && s.filter.col in n.key)
      return;
    c.send(JSON.stringify({ sub: idx, payload: { ...base, new: {}, old: n.key } }));
    return;
  }
  const cat = await catalog(db());
  const rel = cat.relations.get(`${n.schema}.${n.table}`);
  if (!rel) return;
  const cols = Object.keys(n.key);
  const where = cols.map((k, i) => `${q(k)}::text = $${i + 1}`);
  const params = cols.map((k) => String(n.key[k]));
  if (s.filter) {
    if (!rel.columns.has(s.filter.col)) return;
    where.push(`${q(s.filter.col)}::text = $${params.length + 1}`);
    params.push(s.filter.value);
  }
  const rows = await asIdentity(c.who, (tx) =>
    tx.unsafe(
      `select row_to_json(t)::text as r from ${q(n.schema)}.${q(n.table)} t where ${where.join(" and ")}`,
      params,
    ),
  );
  const r = rows[0] as { r: string } | undefined;
  if (!r) return;
  c.send(
    JSON.stringify({
      sub: idx,
      payload: { ...base, new: JSON.parse(r.r), old: n.type === "UPDATE" ? n.key : {} },
    }),
  );
}

function parseFilter(f: unknown): Sub["filter"] | undefined | null {
  if (typeof f !== "string" || !f) return undefined;
  const m = /^([a-z_][a-z0-9_]*)=eq\.(.+)$/i.exec(f);
  return m ? { col: m[1]!, value: m[2]! } : null;
}

export async function realtimeStream(body: { subs?: unknown }, caller: Caller): Promise<Response> {
  let who: Identity;
  try {
    who = await identify(caller);
  } catch {
    return new Response("unauthorized", { status: 401 });
  }
  const subs: Sub[] = [];
  for (const raw of Array.isArray(body.subs) ? body.subs.slice(0, 20) : []) {
    const r = raw as Record<string, unknown>;
    const filter = parseFilter(r["filter"]);
    if (filter === null || typeof r["table"] !== "string")
      return new Response("bad subscription", { status: 400 });
    const s: Sub = {
      event: typeof r["event"] === "string" ? r["event"].toUpperCase() : "*",
      schema: typeof r["schema"] === "string" ? r["schema"] : "public",
      table: r["table"],
    };
    if (filter) s.filter = filter;
    subs.push(s);
  }
  await listen();
  const exp = typeof who.claims["exp"] === "number" ? (who.claims["exp"] as number) * 1000 : 0;
  let client: Client | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      const enc = new TextEncoder();
      const close = () => {
        if (client) clients.delete(client);
        clearInterval(timer);
        try {
          ctrl.close();
        } catch {
          /* already closed */
        }
      };
      client = {
        who,
        subs,
        send: (data) => {
          try {
            ctrl.enqueue(enc.encode(`data: ${data}\n\n`));
          } catch {
            close();
          }
        },
      };
      clients.add(client);
      ctrl.enqueue(enc.encode(": ok\n\n"));
      timer = setInterval(() => {
        // The token expires: end the stream so the browser reconnects with a fresh one.
        if (exp && Date.now() > exp) return close();
        try {
          ctrl.enqueue(enc.encode(": ping\n\n"));
        } catch {
          close();
        }
      }, 25_000);
    },
    cancel() {
      if (client) clients.delete(client);
      clearInterval(timer);
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
      "x-accel-buffering": "no",
      connection: "keep-alive",
    },
  });
}
