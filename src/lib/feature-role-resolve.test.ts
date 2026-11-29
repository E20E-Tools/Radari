import { describe, expect, test } from "bun:test";
import {
  resolveFeatureRole,
  unverifiedTokenSubject,
  type FeatureRoleReads,
} from "./feature-role-resolve";

const ID = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
const tokenFor = (sub?: unknown) =>
  `${b64({ alg: "HS256" })}.${b64(sub === undefined ? {} : { sub })}.sig`;

function reads(opts: { verified: string | null | Error; role?: string | Error; active?: unknown }) {
  const calls: string[] = [];
  const r: FeatureRoleReads = {
    verifiedUserId: async () => {
      calls.push("verify");
      if (opts.verified instanceof Error) throw opts.verified;
      return opts.verified;
    },
    roleOf: async (id) => {
      calls.push(`role:${id}`);
      if (opts.role instanceof Error) throw opts.role;
      return opts.role;
    },
    activeAdmin: async (id) => {
      calls.push(`active:${id}`);
      if (opts.active instanceof Error) throw opts.active;
      return opts.active;
    },
  };
  return { r, calls };
}

describe("unverifiedTokenSubject", () => {
  test("reads a UUID sub and rejects anything else", () => {
    expect(unverifiedTokenSubject(tokenFor(ID))).toBe(ID);
    expect(unverifiedTokenSubject(tokenFor("not-a-uuid"))).toBeUndefined();
    expect(unverifiedTokenSubject(tokenFor(42))).toBeUndefined();
    expect(unverifiedTokenSubject(tokenFor())).toBeUndefined();
    expect(unverifiedTokenSubject("garbage")).toBeUndefined();
    expect(unverifiedTokenSubject("a.!!!.c")).toBeUndefined();
  });
});

describe("resolveFeatureRole", () => {
  for (const [role, active, expected] of [
    ["admin", true, "admin"],
    ["admin", false, "signed_in"],
    ["admin", null, "signed_in"],
    ["editor", true, "editor"],
    ["viewer", true, "viewer"],
    [undefined, true, "signed_in"],
    ["unknown", true, "signed_in"],
  ] as const) {
    test(`role ${String(role)}, active admin ${String(active)} -> ${expected}`, async () => {
      for (const token of [tokenFor(ID), tokenFor()]) {
        const { r } = reads({ verified: ID, role, active });
        expect(await resolveFeatureRole(token, r)).toBe(expected);
      }
    });
  }

  test("a token Auth does not accept is a guest, even with an admin row", async () => {
    for (const token of [tokenFor(ID), tokenFor()]) {
      const { r } = reads({ verified: null, role: "admin", active: true });
      expect(await resolveFeatureRole(token, r)).toBe("guest");
    }
  });

  test("rows read for the token's sub are ignored when Auth verifies a different user", async () => {
    const { r } = reads({ verified: OTHER, role: "admin", active: true });
    expect(await resolveFeatureRole(tokenFor(ID), r)).toBe("guest");
  });

  test("with a sub, Auth and both row reads start together", async () => {
    let release!: (v: string) => void;
    const started: string[] = [];
    const pending = resolveFeatureRole(tokenFor(ID), {
      verifiedUserId: () => {
        started.push("verify");
        return new Promise((res) => (release = res));
      },
      roleOf: async () => (started.push("role"), "admin"),
      activeAdmin: async () => (started.push("active"), true),
    });
    await Promise.resolve();
    expect(started.sort()).toEqual(["active", "role", "verify"]);
    release(ID);
    expect(await pending).toBe("admin");
  });

  test("without a sub, the reads stay in order and use the verified id", async () => {
    const { r, calls } = reads({ verified: ID, role: "admin", active: true });
    expect(await resolveFeatureRole(tokenFor(), r)).toBe("admin");
    expect(calls).toEqual(["verify", `role:${ID}`, `active:${ID}`]);
  });

  test("errors still surface as before", async () => {
    const boom = new Error("auth down");
    for (const token of [tokenFor(ID), tokenFor()]) {
      await expect(resolveFeatureRole(token, reads({ verified: boom }).r)).rejects.toBe(boom);
      await expect(resolveFeatureRole(token, reads({ verified: ID, role: boom }).r)).rejects.toBe(
        boom,
      );
      await expect(
        resolveFeatureRole(token, reads({ verified: ID, role: "admin", active: boom }).r),
      ).rejects.toBe(boom);
    }
  });

  test("a failed early admin check does not affect non-admins", async () => {
    for (const role of ["editor", "viewer", undefined]) {
      const { r } = reads({ verified: ID, role, active: new Error("rpc down") });
      expect(await resolveFeatureRole(tokenFor(ID), r)).not.toBe("guest");
    }
  });
});
