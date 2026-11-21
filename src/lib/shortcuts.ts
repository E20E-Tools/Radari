/** Single-key shortcuts (ignored while typing in a field or with Ctrl/Alt/Cmd held). */
export const OPEN_PALETTE_EVENT = "radar:open-palette";

export type ShortcutAction =
  | { kind: "help" }
  | { kind: "search" }
  | { kind: "go"; to: string; search?: Record<string, string> };

export const SHORTCUTS: { keys: string; label: string; action: ShortcutAction }[] = [
  { keys: "?", label: "Show these shortcuts", action: { kind: "help" } },
  { keys: "/", label: "Search technologies and pages", action: { kind: "search" } },
  {
    keys: "n",
    label: "New request",
    action: { kind: "go", to: "/requests", search: { tab: "new", item: "" } },
  },
  { keys: "g r", label: "Go to the radar", action: { kind: "go", to: "/" } },
  { keys: "g t", label: "Go to all technologies", action: { kind: "go", to: "/technologies" } },
  {
    keys: "g q",
    label: "Go to requests",
    action: { kind: "go", to: "/requests", search: { item: "" } },
  },
  { keys: "g n", label: "Go to notifications", action: { kind: "go", to: "/notifications" } },
  { keys: "g s", label: "Go to settings", action: { kind: "go", to: "/manage" } },
];

/** The action for a key press, given the previous key (for two-key "g x" sequences). */
export function shortcutFor(key: string, previous: string | null): ShortcutAction | null {
  const k = key.length === 1 ? key.toLowerCase() : key;
  const combo = previous === "g" ? `g ${k}` : key === "?" ? "?" : k;
  return SHORTCUTS.find((s) => s.keys === combo)?.action ?? null;
}

/** True when the key press happens inside something the person is typing in. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!el || typeof (el as HTMLElement).closest !== "function") return false;
  const h = el as HTMLElement;
  return (
    !!h.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']") ||
    h.isContentEditable === true
  );
}
