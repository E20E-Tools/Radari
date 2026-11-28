/**
 * "What's new" (Help menu): short, plain-language notes about recent changes people can see.
 * Newest first. `admins` entries are only shown to admins (Settings-only features). Whether a
 * person has seen the latest entry is a per-browser convenience, never stored on the server.
 */
export interface WhatsNewEntry {
  id: string;
  date: string;
  title: string;
  body: string;
  admins?: boolean;
}

export const WHATS_NEW: WhatsNewEntry[] = [
  {
    id: "2026-11-28-layouts",
    date: "2026-11-28",
    title: "Choose how pages look",
    body: "Settings › Appearance › Page layouts now offers choices for the requests page, committee screens and reports, with a preview for each and export, import and reset.",
    admins: true,
  },
  {
    id: "2026-11-28-minutes",
    date: "2026-11-28",
    title: "Formatted committee minutes",
    body: "When switched on, minutes can use headings, lists and links, with a preview before saving.",
    admins: true,
  },
  {
    id: "2026-11-28-notifications",
    date: "2026-11-28",
    title: "Notifications grouped by day",
    body: "The bell now groups notices into Today, Yesterday and earlier dates, and can show only radar, request or committee notices.",
  },
  {
    id: "2026-11-28-faster",
    date: "2026-11-28",
    title: "Faster first load",
    body: "Pages load fewer files at start-up, so the radar and dashboard open sooner.",
  },
];

export const WHATS_NEW_SEEN_KEY = "radar-whats-new-seen-v1";

/** Entries this person can see, newest first. */
export function visibleEntries(isAdmin: boolean, entries = WHATS_NEW): WhatsNewEntry[] {
  return entries.filter((e) => isAdmin || !e.admins);
}

/** True when the newest visible entry is not the one this browser last marked as seen. */
export function hasUnseen(seenId: string | null, isAdmin: boolean, entries = WHATS_NEW): boolean {
  const latest = visibleEntries(isAdmin, entries)[0];
  return !!latest && latest.id !== seenId;
}
