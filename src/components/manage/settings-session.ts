import { resolveTarget } from "@/lib/manage-sections";

export const RECENT_SETTINGS_KEY = "settings-recent-sections-v1";
export const FAVORITE_SETTINGS_KEY = "settings-favorite-sections-v1";
export const FAVORITE_SETTINGS_LIMIT = 8;

export const favoriteSettingsKey = (accountId: string) => `${FAVORITE_SETTINGS_KEY}:${accountId}`;

function knownSectionIds(stored: unknown[], allowed: string[]) {
  return [
    ...new Set(
      stored.flatMap((id) => {
        if (typeof id !== "string") return [];
        const target = resolveTarget(id);
        return target && "section" in target && allowed.includes(target.section)
          ? [target.section]
          : [];
      }),
    ),
  ];
}

/**
 * Stored pins are untrusted: accept only known, de-duplicated registry ids, so the stored list can
 * never grow beyond the registry. Pins hidden by a role/feature change are kept (never evicted) and
 * reappear when access returns; only pins the person can currently open count toward the limit.
 */
export function favoriteSections(raw: string | null, validIds: string[]): string[] {
  if (!raw || raw.length > 4096) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? knownSectionIds(parsed, validIds) : [];
  } catch {
    return [];
  }
}

/** Pins the person cannot open right now (never named in the UI; counted only). */
export function hiddenFavoriteCount(ids: string[], visibleIds: string[]): number {
  return ids.filter((id) => !visibleIds.includes(id)).length;
}

/** True when pinning `id` would exceed the limit; existing pins are never evicted to make room. */
export function favoriteLimitReached(
  previous: string[],
  id: string,
  validIds: string[],
  visibleIds: string[] = validIds,
): boolean {
  const current = previous.filter((saved) => validIds.includes(saved));
  // Hidden pins cannot be unpinned from any visible control, so they never block a new pin.
  const counted = current.filter((saved) => visibleIds.includes(saved));
  return (
    validIds.includes(id) && !current.includes(id) && counted.length >= FAVORITE_SETTINGS_LIMIT
  );
}

export function toggleFavoriteSection(
  previous: string[],
  id: string,
  validIds: string[],
  visibleIds: string[] = validIds,
): string[] {
  const current = [...new Set(previous.filter((saved) => validIds.includes(saved)))];
  if (!validIds.includes(id)) return current;
  if (current.includes(id)) return current.filter((saved) => saved !== id);
  // At the limit the existing pins are kept unchanged; callers show limit feedback instead.
  if (favoriteLimitReached(current, id, validIds, visibleIds)) return current;
  return [id, ...current];
}

export function recentSections(raw: string | null, allowed: string[]): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed) ? knownSectionIds(parsed, allowed).slice(0, 4) : [];
  } catch {
    return [];
  }
}
export function rememberSection(previous: string[], id: string): string[] {
  return [id, ...previous.filter((s) => s !== id)].slice(0, 4);
}
export async function saveForms(forms: { label: string; save: () => Promise<boolean> }[]) {
  const saved: string[] = [],
    failed: string[] = [];
  for (const form of forms) {
    try {
      ((await form.save()) ? saved : failed).push(form.label);
    } catch {
      failed.push(form.label);
    }
  }
  return { saved, failed };
}
