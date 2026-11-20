export const STORAGE_KEY = "radar-assistant-v1";
export const HISTORY_PREFERENCE_KEY = "radar-assistant-storage-v1";
export type HistoryPersistence = "persistent" | "session";

export const historyPreferenceKey = (userId: string) => `${HISTORY_PREFERENCE_KEY}:${userId}`;

/** Unknown or damaged preferences fail safe to the existing preserve-history behavior. */
export function parseHistoryPreference(raw: string | null): HistoryPersistence {
  return raw === "session" ? "session" : "persistent";
}

/** History and its future-storage preference are always separated by account. */
export function historyStore(
  userId: string | null,
  persistence: HistoryPersistence = "persistent",
) {
  if (!userId) return { key: `${STORAGE_KEY}:guest`, area: () => sessionStorage };
  return persistence === "session"
    ? { key: `${STORAGE_KEY}:session:${userId}`, area: () => sessionStorage }
    : { key: `${STORAGE_KEY}:${userId}`, area: () => localStorage };
}

export type StoredAssistantMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  logId?: string | null;
  rating?: 1 | -1 | undefined;
  refs?: { id: string; name: string; href: string }[];
  evidence?: boolean;
};

export const HISTORY_LIMITS = { messages: 40, userChars: 2000, assistantChars: 8000, refs: 12 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Only same-origin technology pages are accepted as stored citation links. */
const SAFE_REF = /^\/tech\/[A-Za-z0-9%._~-]{1,200}$/;

/**
 * Parse browser-stored history as untrusted input: bounded count/lengths, known roles only,
 * citation links limited to same-origin technology pages, and no stale streaming state.
 */
export function parseStoredHistory(raw: string | null): StoredAssistantMessage[] {
  if (!raw || raw.length > 400_000) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: StoredAssistantMessage[] = [];
  for (const m of parsed.slice(-HISTORY_LIMITS.messages)) {
    if (!m || typeof m !== "object") continue;
    const r = m as Record<string, unknown>;
    if ((r["role"] !== "user" && r["role"] !== "assistant") || typeof r["content"] !== "string")
      continue;
    const role = r["role"];
    const content = r["content"].slice(
      0,
      role === "user" ? HISTORY_LIMITS.userChars : HISTORY_LIMITS.assistantChars,
    );
    if (!content.trim()) continue;
    const msg: StoredAssistantMessage = {
      id: typeof r["id"] === "string" && r["id"].length <= 64 ? r["id"] : crypto.randomUUID(),
      role,
      content,
    };
    if (role === "assistant") {
      if (typeof r["logId"] === "string" && UUID.test(r["logId"])) msg.logId = r["logId"];
      if (r["rating"] === 1 || r["rating"] === -1) msg.rating = r["rating"];
      if (typeof r["evidence"] === "boolean") msg.evidence = r["evidence"];
      if (Array.isArray(r["refs"]))
        msg.refs = r["refs"]
          .filter(
            (x): x is { id: string; name: string; href: string } =>
              !!x &&
              typeof x === "object" &&
              typeof (x as Record<string, unknown>)["id"] === "string" &&
              typeof (x as Record<string, unknown>)["name"] === "string" &&
              typeof (x as Record<string, unknown>)["href"] === "string" &&
              SAFE_REF.test((x as Record<string, string>)["href"] ?? ""),
          )
          .slice(0, HISTORY_LIMITS.refs)
          .map((x) => ({ id: x.id.slice(0, 200), name: x.name.slice(0, 200), href: x.href }));
    }
    out.push(msg);
  }
  return out;
}

export type HistoryArea = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export type HistoryAreas = { local: () => HistoryArea; session: () => HistoryArea };
const browserAreas: HistoryAreas = { local: () => localStorage, session: () => sessionStorage };

/**
 * One account conversation bound to exactly one storage record. `writable` is false after the
 * record could not be read (storage error or damaged data): that record is then never replaced
 * by an empty or in-memory history. `dirty` is set only by conversation changes, so opening or
 * switching to a record never writes to it.
 */
export type ConversationState = {
  persistence: HistoryPersistence;
  key: string;
  messages: StoredAssistantMessage[];
  writable: boolean;
  dirty: boolean;
};

function areaFor(userId: string, persistence: HistoryPersistence, areas: HistoryAreas) {
  const store = historyStore(userId, persistence);
  return {
    key: store.key,
    area: persistence === "persistent" && userId ? areas.local : areas.session,
  };
}

/** Reads a record without modifying it; `ok` is false for storage errors and damaged data. */
export function readHistory(
  area: () => HistoryArea,
  key: string,
): { messages: StoredAssistantMessage[]; ok: boolean } {
  let raw: string | null;
  try {
    raw = area().getItem(key);
  } catch {
    return { messages: [], ok: false };
  }
  const messages = parseStoredHistory(raw);
  return { messages, ok: raw === null || messages.length > 0 || raw.trim() === "[]" };
}

export function openConversation(
  userId: string,
  persistence: HistoryPersistence,
  areas: HistoryAreas = browserAreas,
): ConversationState & { readFailed: boolean } {
  const { key, area } = areaFor(userId, persistence, areas);
  const read = readHistory(area, key);
  return {
    persistence,
    key,
    messages: read.messages,
    writable: read.ok,
    dirty: false,
    readFailed: !read.ok,
  };
}

/**
 * Changing future storage shows the destination's own history. Nothing is copied between
 * records and neither record is removed. Refused while a request is running so its answer
 * can never land in a different record from the question.
 */
export function switchConversation(
  state: ConversationState,
  userId: string,
  next: HistoryPersistence,
  busy: boolean,
  areas: HistoryAreas = browserAreas,
): ConversationState & { readFailed: boolean } {
  if (busy || next === state.persistence) return { ...state, readFailed: false };
  return openConversation(userId, next, areas);
}

/** Applies a change only to the record it was made for (stale record changes are ignored). */
export function updateConversation(
  state: ConversationState,
  key: string,
  messages: StoredAssistantMessage[],
): ConversationState {
  return state.key === key ? { ...state, messages, dirty: true } : state;
}

/** Persists changed messages; returns false when storage refused or the record is protected. */
export function persistConversation(
  userId: string,
  state: ConversationState,
  areas: HistoryAreas = browserAreas,
): boolean {
  if (!state.dirty) return true;
  if (!state.writable) return false;
  const { key, area } = areaFor(userId, state.persistence, areas);
  if (key !== state.key) return false;
  try {
    area().setItem(key, JSON.stringify(state.messages.slice(-HISTORY_LIMITS.messages)));
    return true;
  } catch {
    return false;
  }
}

/** "New conversation" explicitly clears the current record only; the other mode is untouched. */
export function clearConversation(
  userId: string,
  state: ConversationState,
  areas: HistoryAreas = browserAreas,
): { state: ConversationState; ok: boolean } {
  const { key, area } = areaFor(userId, state.persistence, areas);
  let ok = true;
  try {
    area().removeItem(key);
  } catch {
    ok = false;
  }
  return { state: { ...state, messages: [], dirty: false, writable: ok || state.writable }, ok };
}
