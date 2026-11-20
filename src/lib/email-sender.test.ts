import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";
import { selectRecipients } from "./committee";
import { sendEmail, sendPasswordReset } from "./email-sender.server";

describe("email sender never sends to sample or *.invalid addresses", () => {
  const env = { ...process.env };
  const realFetch = globalThis.fetch;
  let calls: { url: string; init: RequestInit | undefined }[] = [];
  beforeEach(() => {
    process.env["RESEND_API_KEY"] = "test-key";
    process.env["COMMITTEE_FROM_EMAIL"] = "radar@example.com";
    calls = [];
    globalThis.fetch = mock(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
  });
  afterEach(() => {
    process.env = { ...env };
    globalThis.fetch = realFetch;
  });

  it("drops reserved addresses and sends nothing when none remain", async () => {
    const r = await sendEmail({
      to: ["chair@committee-sample.invalid", "x@corp.INVALID"],
      subject: "Minutes",
      text: "Hi",
    });
    expect(r).toEqual({ ok: false, code: "no_recipients" });
    expect(calls).toHaveLength(0);
  });

  it("keeps real addresses only", async () => {
    const r = await sendEmail(
      {
        to: ["sara@committee-sample.invalid", "member@example.com"],
        subject: "Minutes",
        text: "Hi",
      },
      { lookup: async () => ({ app_metadata: {} }) },
    );
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
    const body = JSON.parse(String(calls[0]?.init?.body)) as { to: string[] };
    expect(body.to).toEqual(["member@example.com"]);
  });

  it("skips administrator-marked test accounts before delivery", async () => {
    const r = await sendEmail(
      { to: ["test@example.com"], subject: "Notice", text: "Notice" },
      { lookup: async () => ({ app_metadata: { test_account: true } }) },
    );
    expect(r).toEqual({ ok: false, code: "no_recipients" });
    expect(calls).toHaveLength(0);
  });

  it("normal accounts are sent even when user-editable metadata says test account", async () => {
    const r = await sendEmail(
      { to: ["normal@example.com"], subject: "Notice", text: "Notice" },
      { lookup: async () => ({ app_metadata: {}, user_metadata: { test_account: true } }) },
    );
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("lookup failure preserves existing delivery behavior", async () => {
    const r = await sendEmail(
      { to: ["normal@example.com"], subject: "Notice", text: "Notice" },
      {
        lookup: async () => {
          throw new Error("unavailable");
        },
      },
    );
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("Auth reset transport uses the same test-account boundary without disclosing the skip", async () => {
    let delivered = 0;
    const deps = {
      lookup: async () => ({ app_metadata: { test_account: true } }),
      deliver: async () => {
        delivered += 1;
        return true;
      },
    };
    expect(await sendPasswordReset({ email: "test@example.com" }, undefined, deps)).toBe(true);
    expect(delivered).toBe(0);
    expect(
      await sendPasswordReset({ email: "normal@example.com" }, undefined, {
        ...deps,
        lookup: async () => ({ app_metadata: {} }),
      }),
    ).toBe(true);
    expect(delivered).toBe(1);
  });

  it("minutes recipients skip sample members and reserved domains", () => {
    expect(
      selectRecipients(
        [
          {
            email: "chair@committee-sample.invalid",
            fullName: "Sample",
            active: true,
            isSample: true,
          },
          { email: "real@example.com", fullName: "Sample flag", active: true, isSample: true },
          { email: "x@corp.invalid", fullName: "Invalid", active: true },
          { email: "", fullName: "Blank", active: true },
          { email: "member@example.com", fullName: "Member", active: true },
        ],
        "me@test.invalid",
      ),
    ).toEqual([{ email: "member@example.com", name: "Member" }]);
  });
});
