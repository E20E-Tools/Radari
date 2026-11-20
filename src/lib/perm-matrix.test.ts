import { describe, expect, test } from "bun:test";
import {
  accessFromRow,
  expiryFromInput,
  permErrorMessage,
  serviceCheckOutcome,
  serviceForFeature,
} from "./perm-matrix";

describe("perm matrix rules", () => {
  test("no row means the role decides", () => expect(accessFromRow(undefined)).toBe("inherit"));
  test("edit wins over view", () =>
    expect(accessFromRow({ can_view: false, can_edit: true })).toBe("edit"));
  test("explicit no access", () =>
    expect(accessFromRow({ can_view: false, can_edit: false })).toBe("none"));
  test("past expiry is refused", () =>
    expect(expiryFromInput("2026-01-01", new Date("2026-11-12T00:00:00Z"))).toBe("invalid"));
  test("future expiry ends that day", () =>
    expect(expiryFromInput("2026-12-31", new Date("2026-11-12T00:00:00Z"))).toBe(
      "2026-12-31T23:59:59.000Z",
    ));
  test("empty expiry means never", () => expect(expiryFromInput("")).toBeNull());
  test("protected group message", () =>
    expect(permErrorMessage("quadrant_group_protected")).toContain("cannot be deleted"));
});

import { isPathDenied, serviceForPath } from "./perm-matrix";
describe("service gates for pages", () => {
  test("technology detail pages use the technologies service", () =>
    expect(serviceForPath("/tech/kafka")).toBe("technologies.view"));
  test("/history matches but /historyx does not", () => {
    expect(serviceForPath("/history")).toBe("history.view");
    expect(serviceForPath("/historyx")).toBeUndefined();
  });
  test("explicit none hides the page", () =>
    expect(isPathDenied("/trends", { "trends.view": "none" })).toBe(true));
  test("read access keeps the page", () =>
    expect(isPathDenied("/trends", { "trends.view": "read" })).toBe(false));
  test("unknown levels never hide", () => expect(isPathDenied("/trends", null)).toBe(false));
  test("home is never service-gated", () =>
    expect(isPathDenied("/", { "radar.view": "none" })).toBe(false));
});

import { auditGroupNames } from "./perm-matrix";
describe("audit group names", () => {
  const gid = "11111111-1111-1111-1111-111111111111";
  test("deleted group keeps its latest name from the log", () =>
    expect(
      auditGroupNames([
        {
          action: "group_delete",
          subject_type: "group",
          subject_id: gid,
          target: "ZZ UI test group",
        },
        { action: "group_create", subject_type: "group", subject_id: gid, target: "Old name" },
      ]),
    ).toEqual({ [gid]: "ZZ UI test group" }));
  test("grant rows never supply a name and users are ignored", () =>
    expect(
      auditGroupNames([
        {
          action: "set_service_grant",
          subject_type: "group",
          subject_id: gid,
          target: "history.view",
        },
        { action: "group_create", subject_type: "user", subject_id: gid, target: "Not a group" },
      ]),
    ).toEqual({}));
  test("rename wins over the original name (rows are newest first)", () =>
    expect(
      auditGroupNames([
        { action: "group_update", subject_type: "group", subject_id: gid, target: "New name" },
        { action: "group_create", subject_type: "group", subject_id: gid, target: "First name" },
      ]),
    ).toEqual({ [gid]: "New name" }));
});

describe("server service gates", () => {
  test("AI features check ai.use; reports check reports.export; API keys check api.keys", () => {
    expect(serviceForFeature("ai_classify")).toBe("ai.use");
    expect(serviceForFeature("reports_activity")).toBe("reports.export");
    expect(serviceForFeature("api_keys")).toBe("api.keys");
    expect(serviceForFeature("appearance")).toBeUndefined();
  });
  test("only explicit permission_denied denies; missing function is pending; other errors fail closed", () => {
    expect(serviceCheckOutcome(null)).toBe("allowed");
    expect(serviceCheckOutcome({ code: "42501", message: "permission_denied:ai.use" })).toBe(
      "denied",
    );
    expect(serviceCheckOutcome({ code: "PGRST202", message: "not found" })).toBe("pending");
    expect(serviceCheckOutcome({ code: "08006", message: "connection" })).toBe("error");
  });
});
