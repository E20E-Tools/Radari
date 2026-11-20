import { expect, test } from "bun:test";
import { executeIdentity } from "./identity-execution";
test("R03 failed authorization never reaches external mutation", async () => {
  let calls = 0;
  const r = await executeIdentity({
    claim: async () => {
      throw Error("denied");
    },
    apply: async () => {
      calls++;
      return true;
    },
    finish: async () => {
      calls++;
    },
  });
  expect(r.ok).toBe(false);
  expect(calls).toBe(0);
});
test("R03 completed retry never repeats external mutation", async () => {
  let calls = 0;
  const r = await executeIdentity({
    claim: async () => ({ completed: true }),
    apply: async () => {
      calls++;
      return true;
    },
    finish: async () => {
      calls++;
    },
  });
  expect(r.ok).toBe(true);
  expect(calls).toBe(0);
});
test("R03 failed external operation is persisted as failed", async () => {
  const results: boolean[] = [];
  const r = await executeIdentity({
    claim: async () => ({ token: "token", target: "target" }),
    apply: async () => {
      throw Error("timeout");
    },
    finish: async (_, ok) => {
      results.push(ok);
    },
  });
  expect(r.error).toBe("apply_failed");
  expect(results).toEqual([false]);
});
test("R03 completion failure cannot claim a successful change", async () => {
  const r = await executeIdentity({
    claim: async () => ({ token: "token", target: "target" }),
    apply: async () => true,
    finish: async () => {
      throw Error("offline");
    },
  });
  expect(r.ok).toBe(false);
  expect(r.error).toBe("completion_uncertain");
});
test("R03 partial Auth success stays failed until operator reconciliation", async () => {
  let mutations = 0;
  const persisted: boolean[] = [];
  const r = await executeIdentity({
    claim: async () => ({ token: "token", target: "target" }),
    apply: async () => {
      mutations++;
      return false;
    },
    finish: async (_, success) => {
      persisted.push(success);
    },
  });
  expect(mutations).toBe(1);
  expect(r.ok).toBe(false);
  expect(persisted).toEqual([false]);
});
test("R03 malformed claim never applies or completes an external mutation", async () => {
  let calls = 0;
  const r = await executeIdentity({
    claim: async () => ({ target: "target" }),
    apply: async () => {
      calls++;
      return true;
    },
    finish: async () => {
      calls++;
    },
  });
  expect(r.error).toBe("invalid_claim");
  expect(calls).toBe(0);
});
