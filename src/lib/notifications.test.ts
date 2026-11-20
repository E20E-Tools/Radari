import { describe, expect, it } from "bun:test";
import {
  DEFAULT_PREFS,
  buildDigest,
  emailState,
  mergeIncoming,
  sanitizePrefs,
  unreadCount,
  type NotificationRow,
} from "./notifications";

const row = (id: number, extra: Partial<NotificationRow> = {}): NotificationRow => ({
  id,
  kind: "ring",
  item_id: "k8s",
  title_en: "K8s moved",
  title_ar: "انتقلت",
  delivery: "instant",
  email_status: "not_requested",
  read_at: null,
  created_at: "2026-10-15T08:00:00Z",
  ...extra,
});

describe("notifications", () => {
  it("unread counts ignore read rows", () => {
    expect(unreadCount([row(1), row(2, { read_at: "2026-10-15T09:00:00Z" })])).toBe(1);
  });
  it("replayed events do not duplicate", () => {
    const list = mergeIncoming([row(1)], row(1));
    expect(list.length).toBe(1);
    expect(mergeIncoming(list, row(2)).map((r) => r.id)).toEqual([2, 1]);
  });
  it("email is never reported as delivered without a provider", () => {
    expect(emailState({ ...DEFAULT_PREFS, email_requested: true })).toBe("unavailable");
    expect(emailState(DEFAULT_PREFS)).toBe("off");
  });
  it("preferences are sanitized", () => {
    const p = sanitizePrefs({
      digest: "hourly",
      kinds: ["ring", "hack"],
      instant: false,
      muted_item_ids: ["a", "a", 3],
    });
    expect(p.digest).toBe("off");
    expect(p.kinds).toEqual(["ring"]);
    expect(p.instant).toBe(false);
    expect(p.muted_item_ids).toEqual(["a"]);
  });
  it("digest groups by technology within the period", () => {
    const now = new Date("2026-10-15T12:00:00Z");
    const rows = [
      row(1),
      row(2),
      row(3, { item_id: null, kind: "edition" }),
      row(4, { created_at: "2026-10-01T00:00:00Z" }),
    ];
    expect(buildDigest(rows, "daily", now).map((g) => [g.key, g.count])).toEqual([
      ["k8s", 2],
      ["__edition", 1],
    ]);
    expect(buildDigest(rows, "weekly", now).length).toBe(2);
  });
});
