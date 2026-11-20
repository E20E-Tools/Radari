/** Pure rules for Archy's once-per-session welcome. */
export const ARCHY_WELCOME_KEY = "archy_welcomed_v1";
export const ARCHY_HELLO = "Hi! I'm Archy, your tech-radar guide — ready to help in text or voice.";
export const ARCHY_OPEN_LABEL = "Open Archy, the radar assistant";
export const BUBBLE_MS = 9000;
export const WAVE_FALLBACK_MS = 4300;

/** True when this browser session has not been greeted yet; marks it greeted. */
export function claimWelcome(store: Pick<Storage, "getItem" | "setItem"> | null): boolean {
  if (!store) return false;
  try {
    if (store.getItem(ARCHY_WELCOME_KEY)) return false;
    store.setItem(ARCHY_WELCOME_KEY, "1");
    return true;
  } catch {
    return false;
  }
}
