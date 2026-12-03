/**
 * Tech Radar self-hosted: `channel(...).on("postgres_changes", ...)` over a same-origin
 * server-sent event stream. Reconnects with backoff and with a fresh token after refresh.
 * On the server (no window) channels are inert.
 */
import { SELFHOST_PREFIX } from "../shared/spec";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Handler = (payload: any) => void;
interface Binding {
  event: string;
  schema: string;
  table: string;
  filter?: string;
  cb: Handler;
}

export class Channel {
  private bindings: Binding[] = [];
  private abort: AbortController | null = null;
  private closed = false;
  private retry = 0;
  state: "closed" | "joining" | "joined" = "closed";

  constructor(
    readonly topic: string,
    private readonly token: () => Promise<string | undefined>,
  ) {}

  on(
    type: string,
    filter: { event?: string; schema?: string; table?: string; filter?: string },
    cb: Handler,
  ): this {
    if (type === "postgres_changes" && filter.table) {
      const b: Binding = {
        event: filter.event ?? "*",
        schema: filter.schema ?? "public",
        table: filter.table,
        cb,
      };
      if (filter.filter) b.filter = filter.filter;
      this.bindings.push(b);
    }
    return this;
  }

  subscribe(cb?: (status: string, err?: Error) => void): this {
    if (typeof window === "undefined" || !this.bindings.length) {
      cb?.("SUBSCRIBED");
      return this;
    }
    this.closed = false;
    void this.connect(cb);
    return this;
  }

  private async connect(cb?: (status: string, err?: Error) => void) {
    if (this.closed) return;
    this.state = "joining";
    this.abort = new AbortController();
    const subs = this.bindings.map(({ event, schema, table, filter }) => ({
      event,
      schema,
      table,
      filter,
    }));
    try {
      const token = await this.token();
      const headers: Record<string, string> = {
        "content-type": "application/json",
        accept: "text/event-stream",
      };
      if (token) headers["authorization"] = `Bearer ${token}`;
      const r = await fetch(`${SELFHOST_PREFIX}/realtime`, {
        method: "POST",
        headers,
        body: JSON.stringify({ subs }),
        signal: this.abort.signal,
      });
      if (!r.ok || !r.body) throw new Error(`realtime ${r.status}`);
      this.state = "joined";
      this.retry = 0;
      cb?.("SUBSCRIBED");
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = chunk
            .split("\n")
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trim())
            .join("");
          if (!data) continue;
          let msg: any;
          try {
            msg = JSON.parse(data);
          } catch {
            continue;
          }
          const idx = msg.sub as number;
          const b = this.bindings[idx];
          if (b) b.cb(msg.payload);
        }
      }
    } catch (e) {
      if (this.closed) return;
      if (this.state !== "joined")
        cb?.("CHANNEL_ERROR", e instanceof Error ? e : new Error(String(e)));
    }
    this.state = "closed";
    if (this.closed) return;
    const wait = Math.min(30_000, 1_000 * 2 ** this.retry++) + Math.random() * 500;
    setTimeout(() => void this.connect(), wait);
  }

  async unsubscribe() {
    this.closed = true;
    this.abort?.abort();
    this.state = "closed";
    return "ok" as const;
  }
}
