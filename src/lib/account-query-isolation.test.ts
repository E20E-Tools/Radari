import { describe, expect, test } from "bun:test";
import { identityChanged, isAccountScopedQuery } from "./account-query-isolation";

describe("account query isolation", () => {
  test("account-specific keys are dropped, public citation data is kept", () => {
    expect(isAccountScopedQuery({ queryKey: ["ai-suggest", "user-a"] })).toBe(true);
    expect(isAccountScopedQuery({ queryKey: ["technology-requests"] })).toBe(true);
    expect(isAccountScopedQuery({ queryKey: ["citation", "x"] })).toBe(false);
  });
  test("sign-out and switching accounts count as identity changes; first load does not", () => {
    expect(identityChanged(undefined, "a")).toBe(false);
    expect(identityChanged("a", null)).toBe(true);
    expect(identityChanged("a", "b")).toBe(true);
    expect(identityChanged("a", "a")).toBe(false);
  });
});
