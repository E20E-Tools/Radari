import { expect, test } from "bun:test";
import { passwordProblem } from "./password-policy";
import { strongPassword } from "./password-gen";

test("admin-set passwords need at least 12 characters", () => {
  expect(passwordProblem("Abcdefgh123")).toContain("at least 12");
  expect(passwordProblem("Abcdefgh1234")).toBeNull();
});
test("common and repeated passwords are refused", () => {
  expect(passwordProblem("Password1234")).toContain("too common");
  expect(passwordProblem("aaaaaaaaaaaaaa")).toContain("too common");
});
test("generated passwords always pass", () => {
  for (let i = 0; i < 50; i++) expect(passwordProblem(strongPassword())).toBeNull();
});
