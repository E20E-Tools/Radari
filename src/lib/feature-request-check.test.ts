import { expect, test } from "bun:test";
import { checkFeatureRequest } from "./feature-request-check";
import { readFeatureState, unavailableFeatureFlags } from "./feature-state-read";

const unavailable = async () => {
  throw new Error("offline");
};
test("R07 optional API returns 503 on unavailable state", async () => {
  const response = await checkFeatureRequest("/api/public/radar", unavailable, async () => "guest");
  expect(response?.status).toBe(503);
  expect(await response?.json()).toEqual({ error: "feature_state_unavailable" });
});
test("R07 optional page redirects on unavailable state", async () => {
  const response = await checkFeatureRequest("/embed", unavailable, async () => "guest");
  expect(response?.status).toBe(302);
  expect(response?.headers.get("location")).toBe("/unavailable?f=embed");
});
test("R07 core radar never needs the failed optional read", async () => {
  expect(await checkFeatureRequest("/", unavailable, unavailable)).toBeNull();
});
test("R07 a disabled feed remains denied after a successful read", async () => {
  const flags = await readFeatureState(async () => ({
    data: [{ key: "public_export_feed", enabled: false, audience: "everyone" }],
    error: null,
  }));
  const response = await checkFeatureRequest(
    "/api/public/radar",
    async () => flags,
    async () => "guest",
  );
  expect(response?.status).toBe(404);
});
test("R07 restricted embed cannot be reopened by failed role lookup", async () => {
  const flags = {
    ...unavailableFeatureFlags(),
    help_booklet: { key: "help_booklet", enabled: true, audience: "admins" as const },
  };
  const response = await checkFeatureRequest(
    "/downloads/e20e-tech-radar-help-booklet.pdf",
    async () => flags,
    unavailable,
  );
  expect(response?.status).toBe(404);
});
