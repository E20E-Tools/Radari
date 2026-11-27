import { parseViewSpec, type ViewKind, type ViewSpec } from "./ai-view-spec";

/**
 * Archy → Reports / Dashboard hand-off. Archy keeps the validated spec it built in this tab's
 * session storage, keyed by account, and links to the screen; the screen takes it once, validates
 * it again and re-runs it under the person's own session (no second AI call). Another account,
 * a stale entry (10 minutes) or a damaged one is ignored and removed.
 */
const KEY = (userId: string) => `ai-view-handoff-v1:${userId}`;
const MAX_AGE_MS = 10 * 60_000;
/** Same-tab signal so a screen that is already open picks up a new hand-off. */
export const VIEW_HANDOFF_EVENT = "ai-view-handoff";

export interface ViewHandoff {
  kind: ViewKind;
  prompt: string;
  spec: ViewSpec;
}

export function putViewHandoff(userId: string, h: ViewHandoff, now = Date.now()): boolean {
  try {
    sessionStorage.setItem(KEY(userId), JSON.stringify({ ...h, userId, at: now }));
    if (typeof window !== "undefined") window.dispatchEvent(new Event(VIEW_HANDOFF_EVENT));
    return true;
  } catch {
    return false;
  }
}

/** Whether a hand-off for this account and screen is waiting (does not consume it). */
export function hasViewHandoff(userId: string, kind: ViewKind): boolean {
  try {
    const raw = sessionStorage.getItem(KEY(userId));
    return !!raw && (JSON.parse(raw) as { kind?: unknown }).kind === kind;
  } catch {
    return false;
  }
}

export function takeViewHandoff(
  userId: string,
  kind: ViewKind,
  now = Date.now(),
): ViewHandoff | null {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(KEY(userId));
  } catch {
    return null;
  }
  if (!raw) return null;
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    v = {};
  }
  if (v["kind"] !== kind) return null; // leave it for the other screen
  try {
    sessionStorage.removeItem(KEY(userId));
  } catch {
    // nothing else to clean up
  }
  const at = typeof v["at"] === "number" ? v["at"] : 0;
  if (v["userId"] !== userId || now - at > MAX_AGE_MS || now < at) return null;
  const parsed = parseViewSpec(v["spec"], kind);
  if (!parsed.ok) return null;
  const prompt = typeof v["prompt"] === "string" ? v["prompt"].slice(0, 600) : "";
  return { kind, prompt, spec: parsed.spec };
}
