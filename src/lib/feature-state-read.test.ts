import { expect, test } from "bun:test";
import { readFeatureState } from "./feature-state-read";
import { isFeatureAllowed } from "./features";

test("R07 first failed read never supplies enabled defaults", async () => {
  await expect(
    readFeatureState(async () => ({ data: null, error: new Error("offline") })),
  ).rejects.toThrow("feature_state_unavailable");
});
test("R07 a failed read after success cannot reuse stale enabled flags", async () => {
  const first = await readFeatureState(async () => ({
    data: [{ key: "public_api", enabled: true, audience: "everyone" }],
    error: null,
  }));
  expect(first.public_api?.enabled).toBe(true);
  await expect(readFeatureState(async () => ({ data: null, error: "offline" }))).rejects.toThrow(
    "feature_state_unavailable",
  );
});
test("R07 configuration failure is closed", async () => {
  await expect(
    readFeatureState(() => {
      throw new Error("missing configuration");
    }),
  ).rejects.toThrow("feature_state_unavailable");
});
test("R07 missing optional rows cannot enable default-on services", async () => {
  const flags = await readFeatureState(async () => ({ data: [], error: null }));
  expect(isFeatureAllowed("public_api", flags, "admin")).toBe(false);
  expect(isFeatureAllowed("radar_home", flags, "guest")).toBe(true);
});
test("R07 malformed enabled rows are refused", async () => {
  await expect(
    readFeatureState(async () => ({
      data: [{ key: "public_api", enabled: "true", audience: "everyone" }],
      error: null,
    })),
  ).rejects.toThrow("feature_state_unavailable");
});
test("R07 successful disabled state stays disabled while core radar remains available", async () => {
  const flags = await readFeatureState(async () => ({
    data: [{ key: "public_api", enabled: false, audience: "everyone" }],
    error: null,
  }));
  expect(isFeatureAllowed("public_api", flags, "guest")).toBe(false);
  expect(isFeatureAllowed("radar_home", flags, "guest")).toBe(true);
});

import { cachedFeatureState, type FeatureStateCache } from "./feature-state-read";
import { checkFeatureRequest } from "./feature-request-check";
const fail = async () => ({ data: null, error: new Error("offline") });

test("R07 outage with no previous value: non-core denied (503), core allowed, logged", async () => {
  const cache: FeatureStateCache = { flags: null, loggedAt: 0 };
  let logs = 0;
  const read = () => cachedFeatureState(fail, cache, () => logs++, 100_000);
  await expect(read()).rejects.toThrow("feature_state_unavailable");
  const api = await checkFeatureRequest("/api/public/v1/items", read, async () => "guest");
  expect(api?.status).toBe(503);
  expect(await api?.json()).toEqual({ error: "feature_state_unavailable" });
  expect(await checkFeatureRequest("/", read, async () => "guest")).toBeNull();
  expect(logs).toBe(1);
});
test("R07 outage after a successful read reuses the last values, including disabled ones", async () => {
  const cache: FeatureStateCache = { flags: null, loggedAt: 0 };
  await cachedFeatureState(
    async () => ({
      data: [
        { key: "public_api", enabled: true, audience: "everyone" },
        { key: "embed", enabled: false, audience: "everyone" },
      ],
      error: null,
    }),
    cache,
    () => {},
  );
  const stale = await cachedFeatureState(fail, cache, () => {});
  expect(isFeatureAllowed("public_api", stale, "guest")).toBe(true);
  expect(isFeatureAllowed("embed", stale, "guest")).toBe(false);
});
test("R07 outage is logged at most once per minute", async () => {
  const cache: FeatureStateCache = { flags: null, loggedAt: 0 };
  let logs = 0;
  for (const t of [100_000, 120_000, 159_999, 160_000])
    await cachedFeatureState(fail, cache, () => logs++, t).catch(() => {});
  expect(logs).toBe(2);
});
test("Settings follows a saved Demo data value while unset features stay off", async () => {
  const on = await readFeatureState(async () => ({
    data: [{ key: "demo_data", enabled: true, audience: "everyone" }],
    error: null,
  }));
  expect(isFeatureAllowed("demo_data", on, "admin")).toBe(true);
  expect(isFeatureAllowed("ops_monitoring", on, "admin")).toBe(false);
  const off = await readFeatureState(async () => ({
    data: [{ key: "demo_data", enabled: false, audience: "everyone" }],
    error: null,
  }));
  expect(isFeatureAllowed("demo_data", off, "admin")).toBe(false);
});
