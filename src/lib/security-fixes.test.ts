import { describe, expect, test } from "bun:test";
import { canDecide, credentialPath, maskEmail } from "./credential-guard";
import { adrAccess, parseAllowedRepos, toRawAdrUrl } from "./adr";
import { runRecovery, type RecoveryDeps } from "./recovery-flow";

describe("FIX-01 admin credential four-eyes", () => {
  const req = {
    requested_by: "A",
    target_user: "T",
    status: "pending",
    expires_at: new Date(Date.now() + 3600_000).toISOString(),
  };
  test("another admin's credentials go to a pending request", () => {
    expect(credentialPath({ callerId: "A", targetId: "T", targetIsAdmin: true })).toBe("pending");
    expect(credentialPath({ callerId: "A", targetId: "U", targetIsAdmin: false })).toBe("direct");
    expect(credentialPath({ callerId: "A", targetId: "A", targetIsAdmin: true })).toBe("direct");
    expect(
      credentialPath({ callerId: "A", targetId: "T", targetIsAdmin: true, action: "password" }),
    ).toBe("direct");
    expect(
      credentialPath({ callerId: "A", targetId: "T", targetIsAdmin: true, action: "email" }),
    ).toBe("pending");
  });
  test("requester cannot approve own request", () =>
    expect(canDecide(req, "A", true)).toBe("self"));
  test("target cannot approve", () => expect(canDecide(req, "T", true)).toBe("self"));
  test("expired request cannot be approved", () =>
    expect(
      canDecide({ ...req, expires_at: new Date(Date.now() - 1).toISOString() }, "B", true),
    ).toBe("expired"));
  test("a third active admin can decide", () => expect(canDecide(req, "B", true)).toBeNull());
  test("non-admin cannot decide", () => expect(canDecide(req, "B", false)).toBe("forbidden"));
  test("audit masks emails", () => expect(maskEmail("alice@x.com")).toBe("a***@x.com"));
});

describe("FIX-02 ADR repository allowlist", () => {
  const list = parseAllowedRepos("e20e/architecture:docs/adr/");
  const raw = (u: string) => toRawAdrUrl(u)!;
  test("other organisation is refused", () =>
    expect(
      adrAccess(raw("https://github.com/other/secret/blob/main/docs/adr/x.md"), list).allowed,
    ).toBe(false));
  test("allowed repo outside prefix is refused", () =>
    expect(
      adrAccess(raw("https://github.com/e20e/architecture/blob/main/notes.md"), list).allowed,
    ).toBe(false));
  test("allowed repo under prefix sends the token", () =>
    expect(
      adrAccess(raw("https://github.com/e20e/architecture/blob/main/docs/adr/0001.md"), list),
    ).toEqual({ allowed: true, sendToken: true }));
  test("empty list: public fetch only, never a token", () =>
    expect(adrAccess(raw("https://github.com/any/repo/blob/main/a.md"), [])).toEqual({
      allowed: true,
      sendToken: false,
    }));
  test("traversal and query strings are refused", () => {
    expect(toRawAdrUrl("https://github.com/a/b/blob/main/%2e%2e/x.md")).toBeNull();
    expect(toRawAdrUrl("https://github.com/a/b/blob/main/../x.md")).toBeNull();
    expect(toRawAdrUrl("https://github.com/a/b/blob/main/x.md?token=1")).toBeNull();
  });
});

describe("FIX-03 emergency sign-in limits", () => {
  function deps(o: Partial<RecoveryDeps> & { count?: { n: number } } = {}) {
    const calls = { signIn: 0, alerts: 0 };
    const d: RecoveryDeps = {
      hit: async () => ({ allowed: true }),
      signIn: async () => {
        calls.signIn++;
        return { userId: "u", banned: false, access_token: "a", refresh_token: "r" };
      },
      signOut: async () => undefined,
      eligible: async () => true,
      log: async () => undefined,
      recentFailures: async () => 0,
      alertAdmins: async () => {
        calls.alerts++;
      },
      sleep: async () => undefined,
      now: () => 0,
      ...o,
    };
    return { d, calls };
  }
  const input = { email: "a@x.com", password: "pw" };

  test("6th attempt in the window is denied without calling sign-in", async () => {
    let n = 0;
    const { d, calls } = deps({ hit: async (s) => ({ allowed: s === "ip" ? ++n <= 5 : true }) });
    for (let i = 0; i < 5; i++) expect((await runRecovery(d, input)).ok).toBe(true);
    const r = await runRecovery(d, input);
    expect(r).toMatchObject({ ok: false, error: "rate_limited" });
    expect(calls.signIn).toBe(5);
  });
  test("limiter error denies (fail closed)", async () => {
    const { d, calls } = deps({
      hit: async () => {
        throw new Error("db down");
      },
    });
    expect(await runRecovery(d, input)).toEqual({ ok: false, error: "denied" });
    expect(calls.signIn).toBe(0);
  });
  test("not eligible (e.g. demoted bootstrap admin) is denied", async () => {
    const { d } = deps({ eligible: async () => false });
    expect(await runRecovery(d, input)).toEqual({ ok: false, error: "denied" });
  });
  test("3 failures in an hour alert admins", async () => {
    const { d, calls } = deps({ signIn: async () => null, recentFailures: async () => 3 });
    await runRecovery(d, input);
    expect(calls.alerts).toBe(1);
  });
  test("denials wait at least the minimum time", async () => {
    let slept = 0;
    const { d } = deps({
      signIn: async () => null,
      sleep: async (ms) => {
        slept = ms;
      },
    });
    await runRecovery(d, input);
    expect(slept).toBe(400);
  });
});
