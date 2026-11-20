import { describe, expect, it } from "bun:test";
import {
  CONNECTORS,
  requireUpdatedConnector,
  deriveStatus,
  sanitizeConfig,
  validateExternalRef,
} from "./integrations";

describe("integration center", () => {
  it("lists all eight connectors", () => {
    expect(CONNECTORS.length).toBe(8);
  });
  it("never reports ok without secrets and a passing test", () => {
    expect(deriveStatus(false, "pass")).toBe("not_configured");
    expect(deriveStatus(true, "skipped")).toBe("configured");
    expect(deriveStatus(true, "fail")).toBe("error");
    expect(deriveStatus(true, "pass")).toBe("ok");
  });
  it("config drops undeclared and secret-looking fields", () => {
    expect(sanitizeConfig("github", { org: " acme ", token: "ghp_x", extra: "y" })).toEqual({
      org: "acme",
    });
    expect(sanitizeConfig("bogus", { org: "x" })).toEqual({});
  });
  it("external references must be https with known provider", () => {
    expect(
      validateExternalRef({
        item_id: "k8s",
        provider: "github",
        kind: "repository",
        url: "https://github.com/a/b",
      }),
    ).toBeNull();
    expect(
      validateExternalRef({
        item_id: "k8s",
        provider: "github",
        kind: "repository",
        url: "http://github.com/a/b",
      }),
    ).toBe("https_only");
    expect(
      validateExternalRef({
        item_id: "k8s",
        provider: "evil",
        kind: "repository",
        url: "https://x.io",
      }),
    ).toBe("bad_provider");
  });
});

describe("connector saves persist or fail loudly", () => {
  it("zero updated rows is an error", () => {
    expect(() => requireUpdatedConnector([], "github")).toThrow();
    expect(() => requireUpdatedConnector(null, "github")).toThrow();
    expect(() => requireUpdatedConnector([{ key: "jira" }], "github")).toThrow();
  });
  it("the connector's own row counts as saved", () => {
    expect(() => requireUpdatedConnector([{ key: "github" }], "github")).not.toThrow();
  });
  it("every catalogue connector matches the seeded keys", () => {
    expect(CONNECTORS.map((c) => c.key).sort()).toEqual([
      "azure_devops",
      "backstage",
      "entra",
      "github",
      "gitlab",
      "jira",
      "slack",
      "teams",
    ]);
  });
});
