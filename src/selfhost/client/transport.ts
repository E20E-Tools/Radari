/**
 * Tech Radar self-hosted: how the client reaches the backend.
 * Browser: same-origin POSTs to /_selfhost/v1/*. Server: direct calls into the in-process
 * backend that src/selfhost/server/register.ts installs on globalThis (no network hop).
 */
import { SELFHOST_PREFIX, type Caller, type QueryResult, type QuerySpec } from "../shared/spec";

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface AuthReply {
  data: any;
  error: string | null;
  code?: string;
  status: number;
}

export interface Backend {
  query(spec: QuerySpec, caller: Caller): Promise<QueryResult>;
  auth(
    op: string,
    body: Record<string, unknown>,
    caller: Caller,
    meta: { ip?: string },
  ): Promise<AuthReply>;
  storage(
    op: string,
    body: Record<string, unknown>,
    caller: Caller,
    file?: Blob,
  ): Promise<AuthReply>;
}

declare global {
  var __radarSelfhost: Backend | undefined;
}

export interface Transport {
  query(spec: QuerySpec, token: string | undefined, signal?: AbortSignal): Promise<QueryResult>;
  auth(
    op: string,
    body: Record<string, unknown>,
    token?: string,
    service?: boolean,
  ): Promise<AuthReply>;
  storage(
    op: string,
    body: Record<string, unknown>,
    token: string | undefined,
    file?: Blob,
  ): Promise<AuthReply>;
  isService: boolean;
}

const isBrowser = typeof window !== "undefined" && typeof document !== "undefined";

function backend(): Backend {
  const b = globalThis.__radarSelfhost;
  if (!b) throw new Error("Self-host backend is not registered on this server");
  return b;
}

/** URL the server-side fetch wrapper answers in-process (src/selfhost/server/register.ts). */
export const CAPTURE_URL = "http://selfhost.internal/_selfhost/capture";

type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export function createTransport(apiKey: string, customFetch?: FetchLike): Transport {
  const serviceKey = isBrowser ? undefined : process.env["SUPABASE_SERVICE_ROLE_KEY"];
  const service = !!serviceKey && apiKey === serviceKey;
  const callerOf = (bearer: string | undefined): Caller =>
    bearer && serviceKey && bearer === serviceKey
      ? { kind: "service" }
      : bearer && bearer !== apiKey
        ? { kind: "token", token: bearer }
        : service
          ? { kind: "service" }
          : { kind: "anon" };

  if (!isBrowser) {
    // supabase-js lets the app wrap fetch to change headers (for example to send a user's token).
    // Run the wrapper once against an in-process capture URL so its final Authorization header
    // decides who the request runs as, as it would against a real API.
    const callerFor = async (token: string | undefined): Promise<Caller> => {
      if (!customFetch) return callerOf(token);
      const r = await customFetch(CAPTURE_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${token ?? apiKey}`, apikey: apiKey },
      });
      const auth = r.headers.get("x-selfhost-authorization") ?? "";
      return callerOf(auth.startsWith("Bearer ") ? auth.slice(7) : undefined);
    };
    return {
      isService: service,
      query: async (spec, token) => backend().query(spec, await callerFor(token)),
      auth: async (op, body, token, asService) =>
        backend().auth(
          op,
          body,
          asService && service ? { kind: "service" } : await callerFor(token),
          {},
        ),
      storage: async (op, body, token, file) =>
        backend().storage(op, body, await callerFor(token), file),
    };
  }

  const post = async (
    path: string,
    body: BodyInit,
    token: string | undefined,
    type?: string,
    signal?: AbortSignal,
  ) => {
    const headers: Record<string, string> = {};
    if (type) headers["content-type"] = type;
    if (token) headers["authorization"] = `Bearer ${token}`;
    const init: RequestInit = { method: "POST", headers, body, credentials: "same-origin" };
    if (signal) init.signal = signal;
    return fetch(`${SELFHOST_PREFIX}${path}`, init);
  };
  const json = async (r: Response): Promise<AuthReply> => {
    try {
      return (await r.json()) as AuthReply;
    } catch {
      return { data: null, error: `Server error (${r.status})`, status: r.status };
    }
  };
  return {
    isService: false,
    async query(spec, token, signal) {
      const r = await post("/query", JSON.stringify(spec), token, "application/json", signal);
      try {
        return (await r.json()) as QueryResult;
      } catch {
        return {
          data: null,
          error: { message: `Server error (${r.status})`, code: "", details: null, hint: null },
          count: null,
          status: r.status,
          statusText: r.statusText,
        };
      }
    },
    async auth(op, body, token) {
      return json(await post(`/auth/${op}`, JSON.stringify(body), token, "application/json"));
    },
    async storage(op, body, token, file) {
      if (file) {
        const form = new FormData();
        form.set("meta", JSON.stringify(body));
        form.set("file", file);
        return json(await post(`/storage/${op}`, form, token));
      }
      return json(await post(`/storage/${op}`, JSON.stringify(body), token, "application/json"));
    },
  };
}
