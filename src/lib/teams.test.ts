import { describe, expect, test } from "bun:test";
import { teamErrorText } from "./teams";

describe("team error messages", () => {
  test("missing schema reads as not installed", () =>
    expect(teamErrorText("Could not find the function public.team_upsert (PGRST202)")).toBe(
      "Team usage is not installed yet.",
    ));
  test("non-owner change is refused plainly", () =>
    expect(teamErrorText("only admins or the team owner")).toBe(
      "You are not allowed to change this team.",
    ));
  test("report denial for accounts without a role", () =>
    expect(teamErrorText("role holders only")).toBe("Only staff accounts can view this report."));
  test("duplicate team name", () =>
    expect(teamErrorText('duplicate key value violates unique constraint "teams_name_uq"')).toBe(
      "A team with this name already exists.",
    ));
  test("raw unknown errors are not echoed", () =>
    expect(teamErrorText("secret internal detail")).toBe(
      "Something went wrong. Please try again.",
    ));
});
