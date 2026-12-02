"""Reusable fixtures for the end-to-end security suite.

Safety model (see docs/E2E-SECURITY.md):
- Every database statement runs against the disposable socket-only cluster created by
  `scripts/db-test.ts`; the module refuses to load anywhere else.
- The browser and the isolated app server both talk to a local fake backend on 127.0.0.1. Auth is a local GoTrue stand-in with
  real token lifetimes; data requests are executed in Postgres as `anon` or `authenticated` with the
  token's claims, so real grants and RLS decide every answer.
- Any request to a host other than the local app or the fake backend is aborted and recorded; the
  suite fails if one happens. No email, webhook or AI provider is ever reachable.
"""
from __future__ import annotations

import base64
import json
import os
import re
import secrets
import subprocess
import tempfile
import time
import threading
from dataclasses import dataclass
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

DB = os.environ.get("RADAR_DISPOSABLE_DB", "")


def _disposable(marker: str) -> bool:
    """Same rule as scripts/disposable-db.ts: a radar-db-* socket folder directly inside /tmp or,
    on Windows (no /tmp), directly inside the system temp folder. Never a host name."""
    # A ".." part could lead out of the temp folder (e.g. /tmp/radar-db-x/../..), so none is allowed.
    if ".." in marker.replace("\\", "/").split("/"):
        return False
    if re.fullmatch(r"/tmp/radar-db-[^/\\]+", marker):
        return True
    if not os.path.isabs(marker) or not os.path.basename(marker).startswith("radar-db-"):
        return False
    parent = os.path.normcase(os.path.abspath(os.path.dirname(marker)))
    return parent == os.path.normcase(os.path.abspath(tempfile.gettempdir()))


if not DB or os.environ.get("PGHOST") != DB or not _disposable(DB):
    raise RuntimeError("Refusing E2E security run outside the disposable database")

APP = os.environ.get("E2E_APP_URL", "http://localhost:8091")
IDENT = re.compile(r"^[a-z_][a-z0-9_]{0,62}$")


def literal(value) -> str:
    return "'" + str(value).replace("'", "''") + "'"


class SqlError(RuntimeError):
    pass


_FAST = os.environ.get("E2E_SQL_PSQL") != "1"
# Idle kept connections, kept apart by whether calls set a role and JWT claims. Once a session
# has run `set local request.jwt.claims`, the setting reads as an empty string (not NULL) after
# commit, which code reading it as JSON rejects; a fresh psql session never had it set.
_pools: dict[bool, list] = {False: [], True: []}
_pool_lock = threading.Lock()
_pool_state = {"ok": None}  # None = untried, False = psycopg unusable (use psql)


def _acquire(with_claims: bool):
    """A kept libpq connection (same PG* settings as psql), or None to use psql.

    Starting psql for every call costs seconds on a loaded Windows machine, enough to miss the
    app's own 15 s deadline; a kept connection answers in milliseconds. The HTTP server starts a
    thread per request, so connections live in a small shared pool, not per thread. psycopg is
    optional: without it, or if it cannot connect, every call uses psql exactly as before.
    """
    if not _FAST or _pool_state["ok"] is False:
        return None
    with _pool_lock:
        if _pools[with_claims]:
            return _pools[with_claims].pop()
    try:
        import psycopg  # noqa: PLC0415

        c = psycopg.connect("", autocommit=True)
        _pool_state["ok"] = True
        return c
    except Exception:
        if _pool_state["ok"] is None:
            _pool_state["ok"] = False
        return None


def _release(c, with_claims: bool, healthy: bool):
    if healthy and not c.closed:
        with _pool_lock:
            _pools[with_claims].append(c)
    else:
        c.close()


def _sql_fast(conn, body: str, prefix: str):
    """psql -qAt semantics on a kept connection: the last result of `body`, rows by newline,
    columns by |, NULL as empty; the transaction rolls back on error."""
    pg = conn.pgconn
    from psycopg import pq  # noqa: PLC0415

    def run(q: str):
        res = pg.exec_(q.encode())
        if res.status == pq.ExecStatus.FATAL_ERROR:
            msg = (res.error_field(pq.DiagnosticField.MESSAGE_PRIMARY) or b"").decode()
            pg.exec_(b"rollback")
            raise SqlError(msg or (res.error_message or b"").decode().strip())
        return res

    run("begin")
    if prefix:
        run(prefix)
    res = run(body)
    run("commit")
    rows = [
        "|".join((res.get_value(r, c) or b"").decode() for c in range(res.nfields))
        for r in range(res.ntuples)
    ]
    return "\n".join(rows).strip()


def sql(body: str, claims: dict | None = None, role: str | None = None):
    """Runs one statement in its own transaction; `role` is anon/authenticated with JWT claims."""
    prefix = ""
    if role:
        prefix = f"set local role {role}; set local request.jwt.claims = {literal(json.dumps(claims or {}))};"
    conn = _acquire(bool(prefix))
    if conn is not None:
        healthy = False
        try:
            out = _sql_fast(conn, body, prefix)
            healthy = True
        except SqlError:
            healthy = True  # rolled back; the connection is reusable
            raise
        finally:
            _release(conn, bool(prefix), healthy)
        if not out:
            return None
        try:
            return json.loads(out)
        except ValueError:
            return out
    r = subprocess.run(
        ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-c", f"begin; {prefix} {body}; commit;"],
        capture_output=True, text=True, check=False,
    )
    if r.returncode:
        m = re.search(r"ERROR:\s*([^\n]+)", r.stderr)
        raise SqlError(m.group(1) if m else r.stderr.strip())
    out = r.stdout.strip()
    if not out:
        return None
    try:
        return json.loads(out)
    except ValueError:
        return out


@dataclass
class TestUser:
    id: str
    email: str
    password: str
    role: str  # app role in user_roles: viewer/editor/admin


USERS = {
    "admin": TestUser("e2e00001-0000-4000-8000-000000000001", "admin@e2e.invalid", "Adm1n-e2e-only!", "admin"),
    "editor": TestUser("e2e00002-0000-4000-8000-000000000002", "editor@e2e.invalid", "Ed1tor-e2e-only!", "editor"),
    "viewer": TestUser("e2e00003-0000-4000-8000-000000000003", "viewer@e2e.invalid", "V1ewer-e2e-only!", "viewer"),
    "other": TestUser("e2e00004-0000-4000-8000-000000000004", "other@e2e.invalid", "0ther-e2e-only!", "viewer"),
}


def seed_users():
    """Dedicated synthetic users only; signup trigger creates the viewer role, then we set the role."""
    values = ",".join(f"({literal(u.id)},{literal(u.email)})" for u in USERS.values())
    sql(f"insert into auth.users(id,email) values {values} on conflict do nothing")
    for u in USERS.values():
        sql(f"update public.user_roles set role={literal(u.role)} where user_id={literal(u.id)}")
    sql("insert into public.radar_config(key,value) values "
        "('categories','[{\"id\":\"tools\",\"name\":\"Tools\",\"nameAr\":\"\"}]'),"
        "('settings','{\"title\":\"E2E isolated radar\"}') on conflict do nothing")
    # Service switches as a fresh production install has them: every registered service at its default.
    sql("insert into public.feature_flags(key,enabled) select key, default_on from public.feature_registry on conflict do nothing")


def claims_for(user: TestUser) -> dict:
    return {"sub": user.id, "role": "authenticated", "aal": os.environ.get("E2E_AAL", "aal1"), "email": user.email}


SERVICE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "e2e-not-a-real-key")
BACKEND_PORT = int(os.environ.get("E2E_BACKEND_PORT", "54999"))
BACKEND = f"http://127.0.0.1:{BACKEND_PORT}"
# The browser keeps the app's real CSP (connect-src *.supabase.co), so it is given a supabase.co-shaped
# address that Playwright answers from the local backend; that host is never contacted.
BROWSER_BACKEND = "https://e2e-isolated-local.supabase.co"


class FakeBackend:
    """Local GoTrue + PostgREST stand-in bound to the disposable database.

    Served over HTTP on 127.0.0.1 so the browser *and* the isolated app server use it: anon and
    signed-in requests run as `anon`/`authenticated` with claims (real grants + RLS); only the
    synthetic service key maps to `service_role`, exactly like the hosted backend.
    """

    def __init__(self, token_ttl: int = 3600):
        self.token_ttl = token_ttl
        self.tokens: dict = {}
        self.refresh: dict = {}
        self.revoked: set = set()
        self.log: list = []
        self.foreign: list = []
        self.lock = threading.Lock()

    # ---- tokens
    def issue(self, user: TestUser, ttl: int | None = None) -> dict:
        exp = int(time.time()) + (self.token_ttl if ttl is None else ttl)
        # JWT-shaped (HS256, unverifiable signature): supabase-js then validates via /auth/v1/user,
        # so this backend stays the only authority over whether a token is live.
        b64 = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).decode().rstrip("=")
        access = ".".join([b64({"alg": "HS256", "typ": "JWT"}),
                           b64({"sub": user.id, "role": "authenticated", "aud": "authenticated",
                                "email": user.email, "exp": exp, "iat": int(time.time()),
                                "session_id": secrets.token_hex(8), "aal": os.environ.get("E2E_AAL", "aal1"), "jti": secrets.token_hex(8)}),
                           secrets.token_urlsafe(32)])
        ref = secrets.token_urlsafe(24)
        with self.lock:
            self.tokens[access] = (user, exp)
            self.refresh[ref] = user
        return {"access_token": access, "refresh_token": ref, "token_type": "bearer",
                "expires_in": exp - int(time.time()), "expires_at": exp, "user": self.user_json(user)}

    def expire_all(self):
        with self.lock:
            for k, (u, _) in list(self.tokens.items()):
                self.tokens[k] = (u, 0)
            self.refresh.clear()

    @staticmethod
    def user_json(u: TestUser) -> dict:
        return {"id": u.id, "aud": "authenticated", "role": "authenticated", "email": u.email,
                "app_metadata": {"provider": "email"}, "user_metadata": {},
                "created_at": "2026-11-01T00:00:00Z", "factors": []}

    def bearer(self, headers) -> str:
        auth = headers.get("authorization", "") or ""
        return auth[7:] if auth.lower().startswith("bearer ") else ""

    def caller(self, headers) -> TestUser | None:
        tok = self.bearer(headers)
        hit = self.tokens.get(tok)
        if not hit or tok in self.revoked or hit[1] <= time.time():
            return None
        return hit[0]

    # ---- browser routing: only the app and this backend are reachable
    async def handle(self, route):
        u = urlparse(route.request.url)
        origin = f"{u.scheme}://{u.netloc}"
        if origin == BROWSER_BACKEND:
            local = BACKEND + u.path + (("?" + u.query) if u.query else "")
            # Each stand-in request starts psql; on a loaded Windows machine that can pass the
            # default 30 s, so allow two minutes before the browser request fails.
            resp = await route.fetch(url=local, timeout=120000)
            return await route.fulfill(response=resp)
        if origin == APP:
            return await route.continue_()
        if u.hostname not in ("fonts.googleapis.com", "fonts.gstatic.com"):
            self.foreign.append(route.request.url)
        return await route.abort()

    # ---- HTTP server
    def serve(self):
        backend = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _send(self, status, payload=None, headers=None):
                body = b"" if payload is None else json.dumps(payload).encode()
                self.send_response(status)
                self.send_header("content-type", "application/json")
                self.send_header("access-control-allow-origin", "*")
                self.send_header("access-control-allow-headers", "*")
                self.send_header("access-control-allow-methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS,HEAD")
                self.send_header("access-control-expose-headers", "content-range")
                for k, v in (headers or {}).items():
                    self.send_header(k, v)
                self.send_header("content-length", str(len(body)))
                self.end_headers()
                if self.command != "HEAD":
                    self.wfile.write(body)

            def _dispatch(self):
                if self.command == "OPTIONS":
                    return self._send(204)
                n = int(self.headers.get("content-length") or 0)
                raw = self.rfile.read(n).decode() if n else ""
                try:
                    status, payload, hdrs = backend.answer(self.command, self.path, self.headers, raw)
                except Exception as e:  # fixture bug -> visible env failure, never a silent pass
                    status, payload, hdrs = 500, {"message": f"fixture error: {e}"}, {}
                self._send(status, payload, hdrs)

            do_GET = do_POST = do_PATCH = do_PUT = do_DELETE = do_OPTIONS = do_HEAD = _dispatch

        srv = ThreadingHTTPServer(("127.0.0.1", BACKEND_PORT), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        return srv

    def answer(self, method, full_path, headers, raw):
        u = urlparse(full_path)
        path = u.path
        self.log.append((method, path))
        body = {}
        if raw:
            try:
                body = json.loads(raw)
            except ValueError:
                body = {}
        if path.startswith("/auth/v1/"):
            return self._auth(path[len("/auth/v1/"):], u, headers, body)
        if path.startswith("/rest/v1/"):
            return self._rest(method, path[len("/rest/v1/"):], u, headers, body)
        return 404, {"message": "not found"}, {}

    def _auth(self, sub, u, headers, body):
        if sub == "health":
            return 200, {"name": "GoTrue", "version": "e2e"}, {}
        if sub == "token":
            grant = parse_qs(u.query).get("grant_type", [""])[0]
            if grant == "password":
                user = next((x for x in USERS.values() if x.email == body.get("email")), None)
                if not user or body.get("password") != user.password:
                    return 400, {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"}, {}
                return 200, self.issue(user), {}
            if grant == "refresh_token":
                with self.lock:
                    user = self.refresh.pop(body.get("refresh_token", ""), None)
                if not user:
                    return 400, {"code": 400, "error_code": "refresh_token_not_found", "msg": "Invalid Refresh Token: Refresh Token Not Found"}, {}
                return 200, self.issue(user), {}
            return 400, {"msg": "unsupported grant"}, {}
        if sub == "user":
            user = self.caller(headers)
            if not user:
                return 401, {"code": 401, "error_code": "bad_jwt", "msg": "invalid JWT: unable to parse or verify signature, token has invalid claims: token is expired"}, {}
            return 200, self.user_json(user), {}
        if sub.startswith("logout"):
            self.revoked.add(self.bearer(headers))
            return 204, None, {}
        if sub.startswith("factors"):
            return 200, [], {}
        if sub.startswith("admin/"):
            if self.bearer(headers) != SERVICE_KEY and headers.get("apikey") != SERVICE_KEY:
                return 401, {"msg": "service key required"}, {}
            if sub.split("?")[0] == "admin/users" and isinstance(body, dict) and body.get("email"):
                # Synthetic account creation in the disposable database only (signup trigger adds the viewer role).
                new_id = str(sql(f"insert into auth.users(id,email) values (gen_random_uuid(),{literal(body['email'])}) returning id"))
                return 200, {"id": new_id, "email": body["email"], "aud": "authenticated", "role": "authenticated"}, {}
            return 200, {"users": [], "aud": "authenticated"}, {}
        return 200, {}, {}

    def _identity(self, headers):
        tok = self.bearer(headers)
        if tok == SERVICE_KEY or (not tok and headers.get("apikey") == SERVICE_KEY):
            return "service_role", {"role": "service_role"}, None
        user = self.caller(headers)
        if user:
            return "authenticated", claims_for(user), None
        if tok in self.tokens:
            # Expired/revoked tokens are rejected like PostgREST does, never downgraded silently.
            return None, None, (401, {"code": "PGRST301", "message": "JWT expired"}, {})
        return "anon", {"role": "anon"}, None

    def _rest(self, method, sub, u, headers, body):
        role, claims, err = self._identity(headers)
        if err:
            return err
        q = parse_qs(u.query)
        try:
            if sub.startswith("rpc/"):
                name = sub[4:]
                if not IDENT.match(name):
                    return 404, {"message": "unknown function"}, {}
                # Match real PostgREST: a missing function is a 404 PGRST202, not a 500.
                if not sql(f"select count(*) from pg_proc where proname={literal(name)} and pronamespace='public'::regnamespace"):
                    return 404, {"code": "PGRST202", "message": f"Could not find the function public.{name} in the schema cache"}, {}
                args = body if isinstance(body, dict) else {}
                if method == "GET":
                    args = {k: v[0] for k, v in q.items()}
                # Like PostgREST: a JSON array sent for an SQL array parameter (e.g. uuid[]) becomes that array.
                try:
                  arr_types = dict(
                    line.split("|", 1) for line in str(sql(
                        f"select distinct u.n || '|' || format_type(u.t, null) from pg_proc p, "
                        f"unnest(p.proargnames, p.proargtypes::oid[]) u(n, t) where p.proname={literal(name)} "
                        f"and p.pronamespace='public'::regnamespace and format_type(u.t, null) like '%[]'"
                    ) or "").splitlines() if "|" in line)
                except Exception as e:
                  print("ARRTYPES", name, str(e)[:300]); arr_types = {}
                def arg(k, v):
                    if v is None: return "null"
                    if isinstance(v, list) and k in arr_types:
                        return f"array(select jsonb_array_elements_text({literal(json.dumps(v))}::jsonb))::{arr_types[k]}"
                    return literal(json.dumps(v) if isinstance(v, (dict, list)) else v)
                named = ",".join(f"{k} => {arg(k, v)}" for k, v in args.items() if IDENT.match(k))
                retset = sql(f"select coalesce(bool_or(proretset), false) from pg_proc where proname={literal(name)} and pronamespace='public'::regnamespace")
                if retset in (True, "t"):
                    data = sql(f"select coalesce(jsonb_agg(to_jsonb(x)), '[]'::jsonb) from public.{name}({named}) x", claims, role)
                else:
                    data = sql(f"select coalesce(to_jsonb(public.{name}({named})), 'null'::jsonb)", claims, role)
                return 200, data, {}
            table = sub.split("?")[0]
            if not IDENT.match(table):
                return 404, {"message": "unknown table"}, {}
            # Like real PostgREST: a table absent from the schema is a 404 PGRST205.
            if not sql(f"select count(*) from pg_class where relname={literal(table)} and relnamespace='public'::regnamespace"):
                return 404, {"code": "PGRST205", "message": f"Could not find the table 'public.{table}' in the schema cache"}, {}
            where = []
            for k, vs in q.items():
                if not IDENT.match(k) or k in ("select", "order", "limit", "offset"):
                    continue
                v = vs[0]
                for op, sym in (("eq.", "="), ("neq.", "<>"), ("gte.", ">="), ("lte.", "<="), ("gt.", ">"), ("lt.", "<")):
                    if v.startswith(op):
                        val = literal(v[len(op):])
                        if op == "eq.":
                            # Real PostgREST casts the value to the column type, so the ISO timestamp it
                            # returned compares equal; match both the JSON (ISO) and text renderings.
                            where.append(f"({k}::text = {val} or to_jsonb({k}) #>> '{{}}' = {val})")
                        else:
                            where.append(f"{k}::text {sym} {val}")
                        break
                else:
                    if v.startswith("is.null"):
                        where.append(f"{k} is null")
                    elif v.startswith("in.("):
                        items = [x.strip('"') for x in v[4:-1].split(",") if x]
                        where.append(f"{k}::text in ({','.join(literal(x) for x in items) or 'null'})")
            w = (" where " + " and ".join(where)) if where else ""
            if method in ("POST", "PATCH", "DELETE", "PUT"):
                if method == "DELETE":
                    out = sql(f"with x as (delete from public.{table}{w} returning 1) select count(*) from x", claims, role)
                    return 200, [], {}
                rows = body if isinstance(body, list) else [body]
                # Like PostgREST: a JSON array sent for an SQL array column (e.g. text[]) becomes that array.
                col_arrays = dict(line.split("|", 1) for line in str(sql(
                    f"select a.attname || '|' || format_type(a.atttypid, a.atttypmod) from pg_attribute a "
                    f"where a.attrelid = {literal('public.' + table)}::regclass and a.attnum > 0 and not a.attisdropped "
                    f"and format_type(a.atttypid, a.atttypmod) like '%[]'") or "").splitlines() if "|" in line)
                def val(k, v):
                    if v is None: return "null"
                    if isinstance(v, list) and k in col_arrays:
                        return f"array(select jsonb_array_elements_text({literal(json.dumps(v))}::jsonb))::{col_arrays[k]}"
                    return literal(json.dumps(v) if isinstance(v, (dict, list)) else v)
                if method == "PATCH":
                    sets = ",".join(f"{k} = {val(k, v)}" for k, v in rows[0].items() if IDENT.match(k))
                    # Like PostgREST with Prefer: return=representation (supabase-js `.update().select()`):
                    # return the updated rows so compare-and-set callers can see whether a row matched.
                    sel = q.get("select", ["*"])[0]
                    cols = "*" if not all(IDENT.match(c.strip()) for c in sel.split(",")) else sel
                    data = sql(f"with x as (update public.{table} set {sets}{w} returning *) "
                               f"select coalesce(json_agg(t),'[]'::json) from (select {cols} from x) t", claims, role)
                    return 200, data, {}
                cols = sorted({k for r in rows for k in r if IDENT.match(k)})
                vals = ",".join("(" + ",".join(
                    (val(c, r[c]) if r.get(c) is not None else "default")
                    for c in cols) + ")" for r in rows)
                sql(f"insert into public.{table}({','.join(cols)}) values {vals}", claims, role)
                return 201, [], {}
            sel = q.get("select", ["*"])[0]
            cols = "*" if not all(IDENT.match(c.strip()) for c in sel.split(",")) else sel
            order = ""
            if "order" in q:
                parts = []
                for o in q["order"][0].split(","):
                    bits = o.split(".")
                    if IDENT.match(bits[0]):
                        parts.append(bits[0] + (" desc" if "desc" in bits[1:] else ""))
                order = (" order by " + ",".join(parts)) if parts else ""
            limit = int(q.get("limit", ["500"])[0]) if q.get("limit", ["500"])[0].isdigit() else 500
            rng = headers.get("range")
            if rng and "-" in rng:
                a, b = rng.split("-")[:2]
                if a.isdigit() and b.isdigit():
                    limit = int(b) - int(a) + 1
            data = sql(f"select coalesce(json_agg(t),'[]'::json) from (select {cols} from public.{table}{w}{order} limit {min(limit, 1000)}) t", claims, role)
            if "vnd.pgrst.object" in (headers.get("accept") or ""):
                if len(data) != 1:
                    return 406, {"code": "PGRST116", "message": "JSON object requested, multiple (or no) rows returned"}, {}
                return 200, data[0], {}
            return 200, data, {"content-range": f"0-{max(len(data) - 1, 0)}/{len(data)}"}
        except SqlError as e:
            msg = str(e)
            self.log.append(("ERROR", f"{sub}: {msg[:200]}"))
            code = "42501" if ("permission denied" in msg or "not_authorized" in msg or "forbidden" in msg) else "P0001"
            return (403 if code == "42501" else 400), {"code": code, "message": msg, "details": None, "hint": None}, {}


class Report:
    """Readable results: one line per scenario plus a JSON file next to screenshots and traces."""

    def __init__(self, out_dir):
        self.out = out_dir
        self.rows = []

    def record(self, area, name, ok, detail="", kind="app"):
        # kind: "app" = genuine application control, "env" = test-environment failure.
        self.rows.append({"area": area, "name": name, "ok": bool(ok), "kind": kind, "detail": str(detail)[:500]})
        print(("PASS" if ok else "FAIL") + f" [{area}] {name}" + (f" — {detail}" if detail and not ok else ""), flush=True)

    def write(self):
        (self.out / "report.json").write_text(json.dumps(self.rows, indent=2))
        lines = ["# E2E security report", "", "| Result | Area | Scenario | Kind | Detail |", "|---|---|---|---|---|"]
        for r in self.rows:
            lines.append(f"| {'PASS' if r['ok'] else 'FAIL'} | {r['area']} | {r['name']} | {r['kind']} | {r['detail'].replace('|', '/')} |")
        (self.out / "report.md").write_text("\n".join(lines) + "\n")
        return all(r["ok"] for r in self.rows)
