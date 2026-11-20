import { expect, test } from "bun:test";
import { credentialDecisionError } from "./credential-guard";

test("R03 execution conflict is returned as a safe explicit denial", () => {
  expect(credentialDecisionError("execution_reserved")).toBe("execution_reserved");
});
test("R03 enabled rollout cannot disguise a required reservation as success", () => {
  expect(credentialDecisionError("reserved_execution_required")).toBe(
    "reserved_execution_required",
  );
});
test("R03 private database details do not cross the error boundary", () => {
  expect(credentialDecisionError("constraint failed with private account details")).toBe("error");
  expect(credentialDecisionError(undefined)).toBe("error");
  expect(credentialDecisionError("not_found_private_suffix")).toBe("error");
});
