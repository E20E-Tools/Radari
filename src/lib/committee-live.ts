/** Live meeting mode helpers (pure): per-item timer text and direction-aware keyboard shortcuts. */

export type LiveAction =
  "next" | "prev" | "timer" | "resetTimer" | "refresh" | "help" | "fullscreen";

/** Remaining time as m:ss; past the limit shows "+m:ss" and over = true. */
export function timerText(
  elapsedSeconds: number,
  limitMinutes: number,
): { text: string; over: boolean } {
  const left = Math.round(limitMinutes * 60 - Math.max(0, elapsedSeconds));
  const abs = Math.abs(left);
  const text = `${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, "0")}`;
  return left < 0 ? { text: `+${text}`, over: true } : { text, over: false };
}

interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: unknown;
}
const typing = (t: unknown) => {
  if (!t || typeof t !== "object") return false;
  const el = t as { tagName?: string; isContentEditable?: boolean };
  return (
    el.isContentEditable === true ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(String(el.tagName ?? ""))
  );
};

/**
 * Shortcuts: arrows follow the reading direction (in Arabic, ← is next), J/K next/previous, T start or
 * pause the timer, 0 reset it, R refresh votes, F full screen, ? help. Ignored while typing or with modifiers.
 */
export function liveShortcut(e: KeyLike): LiveAction | null {
  if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return null;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (k === "ArrowRight") return "next";
  if (k === "ArrowLeft") return "prev";
  switch (k) {
    case "j":
      return "next";
    case "k":
      return "prev";
    case "t":
      return "timer";
    case "0":
      return "resetTimer";
    case "r":
      return "refresh";
    case "f":
      return "fullscreen";
    case "?":
      return "help";
    default:
      return null;
  }
}

export const LIVE_SHORTCUTS: { keys: string; label: string }[] = [
  { keys: "→ / ← · J / K", label: "Next or previous item (follows the reading direction)" },
  { keys: "T", label: "Start or pause the item timer" },
  { keys: "0", label: "Reset the item timer" },
  { keys: "R", label: "Refresh votes now" },
  { keys: "F", label: "Full screen on or off" },
  { keys: "?", label: "Show or hide shortcuts" },
];
