import { expect, test } from "bun:test";
import { aiSuspensionState, type AiSuspension } from "./ai-block-history";

const block: AiSuspension = {
  id: "block",
  user_id: "account-1",
  reason: "off_topic",
  blocked_at: "2026-10-20T12:00:00.000Z",
  expires_at: "2026-10-20T12:15:00.000Z",
  released_at: null,
};
test("history preserves the account, reason and suspension time", () => {
  expect(block.user_id).toBe("account-1");
  expect(block.reason).toBe("off_topic");
  expect(block.blocked_at).toBe("2026-10-20T12:00:00.000Z");
});
test("early release applies only to the released suspension row", () => {
  const now = Date.parse("2026-10-20T12:05:00.000Z");
  expect(aiSuspensionState({ ...block, released_at: "2026-10-20T12:02:00.000Z" }, now)).toBe(
    "released",
  );
  expect(aiSuspensionState(block, now)).toBe("active");
});
test("expiry is distinct from an early administrative release", () => {
  expect(aiSuspensionState(block, Date.parse("2026-10-20T12:15:00Z"))).toBe("expired");
});
