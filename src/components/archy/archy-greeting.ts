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

/** Extra moves baked into the model: how long one play lasts (ms) and how often it repeats. */
export const ARCHY_MOVES = {
  Study: { repetitions: 1, ms: 4100 },
  Exercise: { repetitions: 4, ms: 4900 },
  Sport: { repetitions: 5, ms: 4100 },
} as const;
export type ArchyMove = keyof typeof ARCHY_MOVES;
/** Event the assistant panel sends while it prepares an answer ({ thinking: boolean }). */
export const ARCHY_MOOD_EVENT = "archy:mood";
/** Picks the idle move for the n-th quiet period, cycling through all of them. */
export function idleMove(n: number): ArchyMove {
  const all = Object.keys(ARCHY_MOVES) as ArchyMove[];
  return all[((n % all.length) + all.length) % all.length]!;
}
