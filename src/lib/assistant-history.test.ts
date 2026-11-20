import { expect, test } from "bun:test";
import {
  HISTORY_LIMITS,
  clearConversation,
  historyPreferenceKey,
  historyStore,
  openConversation,
  parseHistoryPreference,
  parseStoredHistory,
  persistConversation,
  switchConversation,
  updateConversation,
  type HistoryArea,
  type HistoryAreas,
  type StoredAssistantMessage,
} from "./assistant-history";

test("stored history is bounded, role-checked and stripped of stale streaming state", () => {
  const many = Array.from({ length: 60 }, (_, i) => ({
    id: `m${i}`,
    role: i % 2 ? "assistant" : "user",
    content: "x".repeat(i === 59 ? 9000 : 3000),
    streaming: true,
  }));
  const out = parseStoredHistory(JSON.stringify(many));
  expect(out.length).toBe(HISTORY_LIMITS.messages);
  expect(out.every((m) => !("streaming" in m))).toBe(true);
  expect(out.find((m) => m.role === "user")?.content.length).toBe(2000);
  expect(out.findLast((m) => m.role === "assistant")?.content.length).toBe(8000);
});

test("unknown roles, non-strings and unsafe citation links are dropped", () => {
  const out = parseStoredHistory(
    JSON.stringify([
      { role: "system", content: "evil" },
      { role: "user", content: 5 },
      {
        role: "assistant",
        content: "ok",
        logId: "not-a-uuid",
        refs: [
          { id: "a", name: "A", href: "/tech/a" },
          { id: "b", name: "B", href: "https://evil.test/tech/b" },
          { id: "c", name: "C", href: "javascript:alert(1)" },
          { id: "d", name: "D", href: "//evil.test" },
        ],
      },
    ]),
  );
  expect(out).toHaveLength(1);
  expect(out[0]?.logId).toBeUndefined();
  expect(out[0]?.refs?.map((r) => r.href)).toEqual(["/tech/a"]);
});

test("malformed or oversized storage yields an empty history", () => {
  expect(parseStoredHistory("{nope")).toEqual([]);
  expect(parseStoredHistory(JSON.stringify({ role: "user" }))).toEqual([]);
  expect(parseStoredHistory("x".repeat(400_001))).toEqual([]);
});

test("future-storage preference defaults to preserving history and separates accounts", () => {
  expect(parseHistoryPreference(null)).toBe("persistent");
  expect(parseHistoryPreference("persistent")).toBe("persistent");
  expect(parseHistoryPreference("session")).toBe("session");
  expect(parseHistoryPreference("delete")).toBe("persistent");
  expect(historyPreferenceKey("a")).not.toBe(historyPreferenceKey("b"));
  expect(historyStore("a").key).not.toBe(historyStore("b").key);
  expect(historyStore("a", "session").key).not.toBe(historyStore("a").key);
  expect(historyStore("a", "session").key).not.toBe(historyStore("b", "session").key);
});

// ---- Storage switching regressions (fake per-browser storage areas, no DOM) ----

function memoryArea(init: Record<string, string> = {}) {
  const data = new Map(Object.entries(init));
  const calls = { set: [] as string[], remove: [] as string[] };
  let failRead = false;
  let failWrite = false;
  const area: HistoryArea = {
    getItem: (k) => {
      if (failRead) throw new DOMException("denied", "SecurityError");
      return data.get(k) ?? null;
    },
    setItem: (k, v) => {
      if (failWrite) throw new DOMException("full", "QuotaExceededError");
      calls.set.push(k);
      data.set(k, v);
    },
    removeItem: (k) => {
      calls.remove.push(k);
      data.delete(k);
    },
  };
  return {
    area,
    data,
    calls,
    failReads: (v: boolean) => (failRead = v),
    failWrites: (v: boolean) => (failWrite = v),
  };
}

const msg = (id: string, content: string, role: "user" | "assistant" = "user") =>
  ({ id, role, content }) as StoredAssistantMessage;
const LOCAL_A = "radar-assistant-v1:acct-a";
const SESSION_A = "radar-assistant-v1:session:acct-a";

function browser(localInit: Record<string, string> = {}, sessionInit: Record<string, string> = {}) {
  const local = memoryArea(localInit);
  const session = memoryArea(sessionInit);
  const areas: HistoryAreas = { local: () => local.area, session: () => session.area };
  return { local, session, areas };
}

const kept = JSON.stringify([msg("k1", "Kept in browser")]);
const sess = JSON.stringify([msg("s1", "Session only question")]);

test("opening a conversation never writes, even when the record is empty", () => {
  const b = browser({ [LOCAL_A]: kept });
  const state = openConversation("acct-a", "persistent", b.areas);
  expect(state.messages.map((m) => m.id)).toEqual(["k1"]);
  expect(persistConversation("acct-a", state, b.areas)).toBe(true);
  expect(b.local.calls.set).toEqual([]);
});

test("persistent → session shows the session history and leaves both records untouched", () => {
  const b = browser({ [LOCAL_A]: kept }, { [SESSION_A]: sess });
  const before = openConversation("acct-a", "persistent", b.areas);
  const after = switchConversation(before, "acct-a", "session", false, b.areas);
  expect(after.key).toBe(SESSION_A);
  expect(after.messages.map((m) => m.id)).toEqual(["s1"]);
  expect(persistConversation("acct-a", after, b.areas)).toBe(true);
  expect(b.local.data.get(LOCAL_A)).toBe(kept);
  expect(b.session.data.get(SESSION_A)).toBe(sess);
  expect(b.local.calls.set).toEqual([]);
  expect(b.session.calls.set).toEqual([]);
});

test("session → persistent never copies session-only messages into browser storage", () => {
  const b = browser({ [LOCAL_A]: kept }, { [SESSION_A]: sess });
  let state = openConversation("acct-a", "session", b.areas);
  state = updateConversation(state, SESSION_A, [...state.messages, msg("s2", "Private follow-up")]);
  expect(persistConversation("acct-a", state, b.areas)).toBe(true);
  state = switchConversation(state, "acct-a", "persistent", false, b.areas);
  expect(state.messages.map((m) => m.id)).toEqual(["k1"]);
  expect(persistConversation("acct-a", state, b.areas)).toBe(true);
  expect(b.local.data.get(LOCAL_A)).toBe(kept);
  expect(b.local.data.get(LOCAL_A)).not.toContain("Session only question");
  expect(b.local.data.get(LOCAL_A)).not.toContain("Private follow-up");
  expect(b.local.calls.set).toEqual([]);
});

test("switching into an empty record shows it empty and writes nothing to it", () => {
  const b = browser({ [LOCAL_A]: kept });
  const state = switchConversation(
    openConversation("acct-a", "persistent", b.areas),
    "acct-a",
    "session",
    false,
    b.areas,
  );
  expect(state.messages).toEqual([]);
  expect(persistConversation("acct-a", state, b.areas)).toBe(true);
  expect(b.session.data.has(SESSION_A)).toBe(false);
});

test("subsequent writes go only to the record currently selected", () => {
  const b = browser({ [LOCAL_A]: kept });
  let state = switchConversation(
    openConversation("acct-a", "persistent", b.areas),
    "acct-a",
    "session",
    false,
    b.areas,
  );
  state = updateConversation(state, SESSION_A, [msg("n1", "New session question")]);
  persistConversation("acct-a", state, b.areas);
  expect(JSON.parse(b.session.data.get(SESSION_A) ?? "[]")).toHaveLength(1);
  expect(b.local.data.get(LOCAL_A)).toBe(kept);
  state = switchConversation(state, "acct-a", "persistent", false, b.areas);
  state = updateConversation(state, LOCAL_A, [...state.messages, msg("n2", "New kept question")]);
  persistConversation("acct-a", state, b.areas);
  expect(JSON.parse(b.local.data.get(LOCAL_A) ?? "[]").map((m: { id: string }) => m.id)).toEqual([
    "k1",
    "n2",
  ]);
  expect(b.session.data.get(SESSION_A)).not.toContain("New kept question");
});

test("reload reopens each record with its own preserved history", () => {
  const b = browser({ [LOCAL_A]: kept }, { [SESSION_A]: sess });
  let state = openConversation("acct-a", "session", b.areas);
  state = updateConversation(state, SESSION_A, [...state.messages, msg("s2", "More")]);
  persistConversation("acct-a", state, b.areas);
  // "Reload": brand-new state from the same storage areas.
  expect(openConversation("acct-a", "session", b.areas).messages.map((m) => m.id)).toEqual([
    "s1",
    "s2",
  ]);
  expect(openConversation("acct-a", "persistent", b.areas).messages.map((m) => m.id)).toEqual([
    "k1",
  ]);
});

test("a failed or damaged read never leads to an empty or replacement write", () => {
  for (const damaged of ["{not json", JSON.stringify([{ role: "system", content: "x" }])]) {
    const b = browser({ [LOCAL_A]: damaged });
    let state = openConversation("acct-a", "persistent", b.areas);
    expect(state.readFailed).toBe(true);
    expect(persistConversation("acct-a", state, b.areas)).toBe(true);
    state = updateConversation(state, LOCAL_A, [msg("n1", "Typed after damage")]);
    expect(persistConversation("acct-a", state, b.areas)).toBe(false);
    expect(b.local.data.get(LOCAL_A)).toBe(damaged);
    expect(b.local.calls.set).toEqual([]);
  }
  const b = browser({}, { [SESSION_A]: sess });
  b.session.failReads(true);
  let state = switchConversation(
    openConversation("acct-a", "persistent", b.areas),
    "acct-a",
    "session",
    false,
    b.areas,
  );
  expect(state.readFailed).toBe(true);
  expect(state.messages).toEqual([]);
  b.session.failReads(false);
  state = updateConversation(state, SESSION_A, []);
  expect(persistConversation("acct-a", state, b.areas)).toBe(false);
  expect(b.session.data.get(SESSION_A)).toBe(sess);
  // A genuinely empty stored list is readable and may be written normally.
  const empty = browser({ [LOCAL_A]: "[]" });
  expect(openConversation("acct-a", "persistent", empty.areas).readFailed).toBe(false);
});

test("write failures are reported instead of being silently ignored", () => {
  const b = browser();
  b.local.failWrites(true);
  let state = openConversation("acct-a", "persistent", b.areas);
  state = updateConversation(state, LOCAL_A, [msg("n1", "Question")]);
  expect(persistConversation("acct-a", state, b.areas)).toBe(false);
});

test("busy requests cannot switch records, and late answers never land in another record", () => {
  const b = browser({ [LOCAL_A]: kept }, { [SESSION_A]: sess });
  let state = openConversation("acct-a", "persistent", b.areas);
  const recordAtSend = state.key;
  state = updateConversation(state, recordAtSend, [...state.messages, msg("q", "Question")]);
  const refused = switchConversation(state, "acct-a", "session", true, b.areas);
  expect(refused.key).toBe(LOCAL_A);
  expect(refused.messages.map((m) => m.id)).toEqual(["k1", "q"]);
  // Even if a switch happened, a late answer for the old record is ignored by the new one.
  const switched = switchConversation(state, "acct-a", "session", false, b.areas);
  const late = updateConversation(switched, recordAtSend, [msg("a", "Answer", "assistant")]);
  expect(late).toBe(switched);
  expect(persistConversation("acct-a", late, b.areas)).toBe(true);
  expect(b.session.data.get(SESSION_A)).toBe(sess);
});

test("account changes keep every account's records and preferences separate", () => {
  const LOCAL_B = "radar-assistant-v1:acct-b";
  const b = browser({ [LOCAL_A]: kept });
  let a = openConversation("acct-a", "persistent", b.areas);
  let other = openConversation("acct-b", "persistent", b.areas);
  expect(other.key).toBe(LOCAL_B);
  expect(other.messages).toEqual([]);
  other = updateConversation(other, LOCAL_B, [msg("b1", "B question")]);
  persistConversation("acct-b", other, b.areas);
  // A state for one account is never written under another account's key.
  expect(persistConversation("acct-a", other, b.areas)).toBe(false);
  a = switchConversation(a, "acct-a", "session", false, b.areas);
  expect(a.key).toBe(SESSION_A);
  expect(b.local.data.get(LOCAL_A)).toBe(kept);
  expect(b.local.data.get(LOCAL_B)).toContain("B question");
  expect(openConversation("acct-b", "session", b.areas).messages).toEqual([]);
});

test("New conversation clears only the record shown; the other option is untouched", () => {
  const b = browser({ [LOCAL_A]: kept }, { [SESSION_A]: sess });
  const state = openConversation("acct-a", "session", b.areas);
  const cleared = clearConversation("acct-a", state, b.areas);
  expect(cleared.ok).toBe(true);
  expect(cleared.state.messages).toEqual([]);
  expect(b.session.data.has(SESSION_A)).toBe(false);
  expect(b.local.data.get(LOCAL_A)).toBe(kept);
  expect(b.local.calls.remove).toEqual([]);
});

test("sign-out handling is not expanded: no session-only history is deleted by the assistant", async () => {
  const source = await Bun.file(new URL("../components/AssistantChat.tsx", import.meta.url)).text();
  expect(source).not.toContain("sessionStorage.removeItem");
  expect(source).not.toContain("Object.keys(sessionStorage)");
  // The pre-existing sign-out rule for browser-kept records stays in place unchanged.
  expect(source).toContain('if (event !== "SIGNED_OUT") return;');
});
