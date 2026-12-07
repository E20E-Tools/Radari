/**
 * Tech Radar self-hosted: the sign-in client with the supabase-js `auth` methods the app uses.
 * Browser: keeps the session in localStorage, refreshes it before expiry, emits auth events.
 * Server: no stored session; tokens are passed explicitly or through the client's headers.
 */
import type { Transport } from "./transport";

/* eslint-disable @typescript-eslint/no-explicit-any */
export type AuthEvent =
  | "INITIAL_SESSION"
  | "SIGNED_IN"
  | "SIGNED_OUT"
  | "TOKEN_REFRESHED"
  | "USER_UPDATED"
  | "PASSWORD_RECOVERY"
  | "MFA_CHALLENGE_VERIFIED";

export interface Session {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at: number;
  token_type: "bearer";
  user: any;
}

type Listener = (event: AuthEvent, session: Session | null) => void | Promise<void>;

export class AuthError extends Error {
  status: number | undefined;
  code: string | undefined;
  constructor(message: string, status?: number, code?: string, name = "AuthApiError") {
    super(message);
    this.name = name;
    this.status = status;
    this.code = code;
  }
}

const missing = () =>
  new AuthError("Auth session missing!", 400, "session_missing", "AuthSessionMissingError");

function decodeJwt(token: string): any {
  const part = token.split(".")[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const pad = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const json =
      typeof atob === "function"
        ? decodeURIComponent(
            Array.from(atob(pad), (c) => "%" + c.charCodeAt(0).toString(16).padStart(2, "0")).join(
              "",
            ),
          )
        : Buffer.from(pad, "base64").toString("utf8");
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export class AuthClient {
  private session: Session | null = null;
  private listeners = new Set<Listener>();
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private refreshing: Promise<Session | null> | null = null;
  private ready: Promise<void>;
  readonly mfa: Mfa;
  readonly admin: Admin;

  constructor(
    private readonly t: Transport,
    private readonly opts: {
      persist: boolean;
      storageKey: string;
      storage: Storage | undefined;
      autoRefresh: boolean;
      /** Token from the client's global Authorization header (server use). */
      headerToken: string | undefined;
    },
  ) {
    this.mfa = new Mfa(this);
    this.admin = new Admin(t);
    this.ready = this.init();
  }

  // ---------------------------------------------------------------- session store
  private async init() {
    if (!this.opts.persist || !this.opts.storage) return;
    if (
      typeof window !== "undefined" &&
      /access_token=|error_description=/.test(window.location.hash)
    ) {
      const p = new URLSearchParams(window.location.hash.slice(1));
      const access = p.get("access_token");
      const refresh = p.get("refresh_token");
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      if (access && refresh) {
        const r = await this.t.auth("user", {}, access);
        if (!r.error) {
          this.store(this.build(access, refresh, r.data.user));
          const type = p.get("type");
          queueMicrotask(() => this.emit(type === "recovery" ? "PASSWORD_RECOVERY" : "SIGNED_IN"));
          return;
        }
      }
    }
    try {
      const raw = this.opts.storage.getItem(this.opts.storageKey);
      this.session = raw ? (JSON.parse(raw) as Session) : null;
    } catch {
      this.session = null;
    }
    if (this.session) this.schedule();
    if (typeof window !== "undefined") {
      window.addEventListener("storage", (e) => {
        if (e.key !== this.opts.storageKey) return;
        const next = e.newValue ? (JSON.parse(e.newValue) as Session) : null;
        const was = this.session;
        this.session = next;
        if (!next && was) this.emit("SIGNED_OUT");
        else if (next && !was) this.emit("SIGNED_IN");
        else if (next) this.emit("TOKEN_REFRESHED");
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") void this.getSession();
      });
    }
  }

  private build(access: string, refresh: string, user: any): Session {
    const claims = decodeJwt(access) ?? {};
    const exp = Number(claims.exp ?? 0);
    return {
      access_token: access,
      refresh_token: refresh,
      expires_at: exp,
      expires_in: Math.max(0, exp - Math.floor(Date.now() / 1000)),
      token_type: "bearer",
      user,
    };
  }

  private store(s: Session | null) {
    this.session = s;
    if (this.opts.persist && this.opts.storage) {
      try {
        if (s) this.opts.storage.setItem(this.opts.storageKey, JSON.stringify(s));
        else this.opts.storage.removeItem(this.opts.storageKey);
      } catch {
        /* storage blocked: the session lives in memory only */
      }
    }
    this.schedule();
  }

  private schedule() {
    clearTimeout(this.refreshTimer);
    if (!this.opts.autoRefresh || !this.session || typeof window === "undefined") return;
    const ms = Math.max(5_000, (this.session.expires_at - 60) * 1000 - Date.now());
    this.refreshTimer = setTimeout(() => void this.refresh(), Math.min(ms, 2_147_000_000));
  }

  private emit(event: AuthEvent) {
    for (const l of [...this.listeners]) {
      try {
        void l(event, this.session);
      } catch (e) {
        console.error(e);
      }
    }
  }

  private async refresh(): Promise<Session | null> {
    if (this.refreshing) return this.refreshing;
    const current = this.session;
    if (!current) return null;
    this.refreshing = (async () => {
      const r = await this.t.auth("token", {
        grant_type: "refresh_token",
        refresh_token: current.refresh_token,
      });
      if (r.error) {
        // Another tab may have rotated the token already.
        const raw = this.opts.storage?.getItem(this.opts.storageKey);
        const other = raw ? (JSON.parse(raw) as Session) : null;
        if (other && other.refresh_token !== current.refresh_token) {
          this.session = other;
          this.schedule();
          return other;
        }
        if (r.status === 400 || r.status === 401 || r.status === 403) {
          this.store(null);
          this.emit("SIGNED_OUT");
        }
        return null;
      }
      this.store(r.data.session as Session);
      this.emit("TOKEN_REFRESHED");
      return this.session;
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  /** Access token for requests: the stored session (refreshed when close to expiry) or the header token. */
  async accessToken(): Promise<string | undefined> {
    await this.ready;
    if (this.session) {
      if (this.session.expires_at * 1000 - Date.now() < 30_000) await this.refresh();
      return this.session?.access_token;
    }
    return this.opts.headerToken;
  }

  /**
   * The server refused `token`. If it is the stored session's, refresh it; when that fails too
   * (refresh token unknown: e.g. the site was reinstalled) the session is dropped and SIGNED_OUT
   * emitted, so the app continues as a guest instead of failing every read. Returns the token to
   * retry with (the same one when nothing changed).
   */
  async tokenRejected(token: string): Promise<string | undefined> {
    await this.ready;
    if (!this.session || this.session.access_token !== token) return this.accessToken();
    await this.refresh();
    return this.session?.access_token ?? this.opts.headerToken;
  }

  /** For the client: apply a new session from an MFA step. */
  async applySession(s: Session, event: AuthEvent) {
    this.store(s);
    this.emit(event);
  }

  // ---------------------------------------------------------------- public API
  onAuthStateChange(cb: Listener) {
    this.listeners.add(cb);
    void this.ready.then(() => {
      if (this.listeners.has(cb)) void cb("INITIAL_SESSION", this.session);
    });
    return {
      data: {
        subscription: {
          id: Math.random().toString(36).slice(2),
          callback: cb,
          unsubscribe: () => this.listeners.delete(cb),
        },
      },
    };
  }

  async getSession(): Promise<{ data: { session: Session | null }; error: AuthError | null }> {
    await this.ready;
    if (this.session && this.session.expires_at * 1000 - Date.now() < 30_000) await this.refresh();
    return { data: { session: this.session }, error: null };
  }

  async refreshSession(arg?: { refresh_token: string }) {
    await this.ready;
    if (arg?.refresh_token && !this.session)
      this.session = { ...this.build("", arg.refresh_token, null), access_token: "" };
    const s = await this.refresh();
    return s
      ? { data: { session: s, user: s.user }, error: null }
      : { data: { session: null, user: null }, error: missing() };
  }

  async getUser(jwt?: string): Promise<{ data: { user: any }; error: AuthError | null }> {
    const token = jwt ?? (await this.accessToken());
    if (!token) return { data: { user: null }, error: missing() };
    const r = await this.t.auth("user", {}, token);
    if (r.error) return { data: { user: null }, error: new AuthError(r.error, r.status, r.code) };
    return { data: { user: r.data.user }, error: null };
  }

  async getClaims(jwt?: string) {
    const token = jwt ?? (await this.accessToken());
    if (!token) return { data: null, error: missing() };
    const r = await this.t.auth("claims", {}, token);
    if (r.error) return { data: null, error: new AuthError(r.error, r.status, r.code) };
    return { data: r.data as { claims: any; header: any; signature: Uint8Array }, error: null };
  }

  async signInWithPassword(c: { email?: string; phone?: string; password: string }) {
    const r = await this.t.auth("token", {
      grant_type: "password",
      email: c.email,
      password: c.password,
    });
    if (r.error)
      return {
        data: { user: null, session: null },
        error: new AuthError(r.error, r.status, r.code ?? "invalid_credentials"),
      };
    this.store(r.data.session as Session);
    this.emit("SIGNED_IN");
    return { data: { user: r.data.session.user, session: this.session }, error: null };
  }

  async setSession(s: { access_token: string; refresh_token: string }) {
    const r = await this.t.auth("user", {}, s.access_token);
    if (r.error)
      return {
        data: { user: null, session: null },
        error: new AuthError(r.error, r.status, r.code),
      };
    this.store(this.build(s.access_token, s.refresh_token, r.data.user));
    this.emit("SIGNED_IN");
    return { data: { user: r.data.user, session: this.session }, error: null };
  }

  async signOut(opts?: { scope?: "global" | "local" | "others" }) {
    await this.ready;
    const token = this.session?.access_token;
    if (token && opts?.scope !== "local")
      await this.t.auth("logout", { scope: opts?.scope ?? "global" }, token);
    if (opts?.scope !== "others") {
      this.store(null);
      this.emit("SIGNED_OUT");
    }
    return { error: null };
  }

  async updateUser(attrs: { password?: string; email?: string; data?: Record<string, unknown> }) {
    const token = await this.accessToken();
    if (!token) return { data: { user: null }, error: missing() };
    const r = await this.t.auth("update", attrs, token);
    if (r.error) return { data: { user: null }, error: new AuthError(r.error, r.status, r.code) };
    if (this.session) this.store({ ...this.session, user: r.data.user });
    this.emit("USER_UPDATED");
    return { data: { user: r.data.user }, error: null };
  }

  async resetPasswordForEmail(email: string, opts?: { redirectTo?: string }) {
    const r = await this.t.auth("recover", { email, redirect_to: opts?.redirectTo });
    return { data: {}, error: r.error ? new AuthError(r.error, r.status, r.code) : null };
  }

  async signInWithSSO(p: {
    domain?: string;
    providerId?: string;
    options?: { redirectTo?: string };
  }) {
    const r = await this.t.auth("sso", {
      domain: p.domain,
      provider_id: p.providerId,
      redirect_to: p.options?.redirectTo,
    });
    if (r.error) return { data: null, error: new AuthError(r.error, r.status, r.code) };
    return { data: { url: r.data.url as string }, error: null };
  }

  async signUp(): Promise<{ data: { user: null; session: null }; error: AuthError }> {
    return {
      data: { user: null, session: null },
      error: new AuthError("Signups not allowed for this instance", 422, "signup_disabled"),
    };
  }

  async exchangeCodeForSession() {
    return { data: { session: null, user: null }, error: new AuthError("Not supported", 400) };
  }

  startAutoRefresh() {
    this.schedule();
  }
  stopAutoRefresh() {
    clearTimeout(this.refreshTimer);
  }

  /** @internal */
  transport() {
    return this.t;
  }
}

class Mfa {
  constructor(private readonly a: AuthClient) {}
  private async call(op: string, body: Record<string, unknown>) {
    const token = await this.a.accessToken();
    if (!token) return { data: null, error: missing() as AuthError, status: 401 };
    const r = await this.a.transport().auth(`mfa/${op}`, body, token);
    return r.error
      ? { data: null, error: new AuthError(r.error, r.status, r.code), status: r.status }
      : { data: r.data, error: null, status: r.status };
  }
  async listFactors() {
    const r = await this.call("factors", {});
    if (r.error) return { data: null, error: r.error };
    const all = r.data.factors as any[];
    return {
      data: {
        all,
        totp: all.filter((f) => f.factor_type === "totp" && f.status === "verified"),
        phone: [],
      },
      error: null,
    };
  }
  async enroll(p: { factorType: "totp"; friendlyName?: string; issuer?: string }) {
    const r = await this.call("enroll", { friendly_name: p.friendlyName, issuer: p.issuer });
    return { data: r.data, error: r.error };
  }
  async challenge(p: { factorId: string }) {
    const r = await this.call("challenge", { factor_id: p.factorId });
    return { data: r.data, error: r.error };
  }
  async verify(p: { factorId: string; challengeId: string; code: string }) {
    const r = await this.call("verify", {
      factor_id: p.factorId,
      challenge_id: p.challengeId,
      code: p.code,
    });
    if (r.error) return { data: null, error: r.error };
    await this.a.applySession(r.data.session as Session, "MFA_CHALLENGE_VERIFIED");
    return { data: r.data.session, error: null };
  }
  async challengeAndVerify(p: { factorId: string; code: string }) {
    const c = await this.challenge({ factorId: p.factorId });
    if (c.error) return { data: null, error: c.error };
    return this.verify({ factorId: p.factorId, challengeId: c.data.id as string, code: p.code });
  }
  async unenroll(p: { factorId: string }) {
    const r = await this.call("unenroll", { factor_id: p.factorId });
    return { data: r.data, error: r.error };
  }
  async getAuthenticatorAssuranceLevel() {
    const r = await this.call("aal", {});
    return { data: r.data, error: r.error };
  }
}

/** Service-role user administration (server only). */
class Admin {
  constructor(private readonly t: Transport) {}
  private async call(op: string, body: Record<string, unknown>) {
    const r = await this.t.auth(`admin/${op}`, body, undefined, true);
    return r.error
      ? { data: { user: null } as any, error: new AuthError(r.error, r.status, r.code) }
      : { data: r.data, error: null };
  }
  getUserById(id: string) {
    return this.call("get", { id });
  }
  listUsers(p?: { page?: number; perPage?: number }) {
    return this.call("list", { page: p?.page ?? 1, per_page: p?.perPage ?? 50 });
  }
  createUser(attrs: Record<string, unknown>) {
    return this.call("create", attrs);
  }
  updateUserById(id: string, attrs: Record<string, unknown>) {
    return this.call("update", { ...attrs, id });
  }
  deleteUser(id: string, shouldSoftDelete = false) {
    return this.call("delete", { id, soft: shouldSoftDelete });
  }
  inviteUserByEmail(email: string, opts?: { redirectTo?: string; data?: Record<string, unknown> }) {
    return this.call("invite", { email, redirect_to: opts?.redirectTo, data: opts?.data });
  }
  generateLink(p: { type: string; email: string; options?: { redirectTo?: string } }) {
    return this.call("generate_link", {
      type: p.type,
      email: p.email,
      redirect_to: p.options?.redirectTo,
    });
  }
  signOut(jwt: string, scope: "global" | "local" | "others" = "global") {
    return this.t
      .auth("logout", { scope }, jwt)
      .then((r) => ({ data: null, error: r.error ? new AuthError(r.error, r.status) : null }));
  }
}
