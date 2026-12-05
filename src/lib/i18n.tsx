import { createContext, useContext } from "react";
// English-only since 2026-11-18 (owner decision). English text only; there is no language
// or direction setting.
/** Interface text; English is the only language, so this is any English string. */
export type UiText = string;

/** The only interface language. */
export type Lang = "en";

export const dict = {
  en: {
    appName: "Tech Radar",
    tagline: "Technology choices, plotted and reviewed.",
    radar: "Radar",
    list: "List",
    admin: "Settings",
    search: "Search technologies…",
    quadrant: "Quadrant",
    ring: "Ring",
    tag: "Tag",
    status: "Change",
    all: "All",
    reset: "Reset filters",
    results: "{n} technologies",
    empty: "No technologies match these filters.",
    overview: "Overview",
    rationale: "Why this ring",
    history: "History",
    tags: "Tags",
    close: "Close",
    addItem: "Add technology",
    editItem: "Edit technology",
    deleteItem: "Delete",
    save: "Save",
    cancel: "Cancel",
    name: "Name (English)",
    nameAr: "Name (Arabic)",
    description: "Overview (English)",
    descriptionAr: "Overview (Arabic)",
    rationaleEn: "Rationale (English)",
    rationaleArLabel: "Rationale (Arabic)",
    tagsField: "Tags (comma separated)",
    restore: "Restore defaults",
    manageIntro: "Manage radar content, configuration, people and oversight from one place.",
    theme: "Theme",
    language: "English",
    "ring.adopt": "Adopt",
    "ring.trial": "Trial",
    "ring.assess": "Assess",
    "ring.hold": "Hold",
    "quadrant.platforms": "Platforms & Infrastructure",
    "quadrant.languages": "Frameworks & Languages",
    "quadrant.tools": "Tools & DevOps",
    "quadrant.data": "Data & AI",
    "status.new": "New",
    "status.moved-in": "Moved in",
    "status.moved-out": "Moved out",
    "status.no-change": "No change",
    "assess.title": "Assessment",
    "assess.weighted": "Weighted score",
    "assess.status.draft": "Draft",
    "assess.status.in_review": "In review",
    "assess.status.approved": "Approved",
    "assess.rationaleLabel": "Rationale",
    "assess.evidence": "Evidence links (https://…, one per line)",
    "assess.nextReview": "Next review date",
    "assess.new": "New assessment",
    "assess.edit": "Edit assessment",
    "assess.submit": "Submit for review",
    "assess.approve": "Approve",
    "assess.return": "Return to draft",
    "assess.exportCsv": "Export CSV",
    "assess.score": "Score (1-5)",
    "assess.note": "Note",
    "assess.empty": "No assessment yet.",
    "assess.disclaimer":
      "Scores inform the decision; ring placement stays a human, approved decision.",
    "assess.warn.missing_scores": "Some criteria have no score yet.",
    "assess.warn.no_evidence": "No evidence links attached.",
    "assess.warn.no_rationale": "Rationale is missing.",
    "assess.warn.review_overdue": "Review date has passed.",
    "assess.warn.review_missing": "No next review date set.",
  },
} as const;

export type TKey = keyof (typeof dict)["en"];

/** Translation key for a ring id (`adopt` → `ring.adopt`); the one place that widens a ring to a key. */
export const ringKey = (ring: string): TKey => `ring.${ring}` as TKey;

export interface I18nValue {
  t: (key: TKey, vars?: Record<string, string | number>) => string;
  /** English pass-through with {var} substitution. */
  tx: (text: UiText, vars?: Record<string, string | number>) => string;
  tl: (text: string, vars?: Record<string, string | number>) => string;
  fmtDate: (
    value: string | number | Date | null | undefined,
    opts?: Intl.DateTimeFormatOptions,
    enLocale?: string,
  ) => string;
}

function formatDate(
  value: string | number | Date | null | undefined,
  opts: Intl.DateTimeFormatOptions = { dateStyle: "medium" },
  locale = "en",
): string {
  if (value === null || value === undefined || value === "") return "";
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return new Intl.DateTimeFormat(locale, opts).format(d);
}

/** Translator signature shared by pure helpers; `enTr` keeps English. */
export type Tr = (text: UiText, vars?: Record<string, string | number>) => string;
export const enTr: Tr = (text, vars) => fill(text, vars);

export function fill(text: string, vars?: Record<string, string | number>): string {
  let out = text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

/** The single English interface value (no switchable language). */
export const EN_I18N: I18nValue = {
  t: (key, vars) => fill(dict.en[key] ?? key, vars),
  tx: (text, vars) => fill(text, vars),
  tl: (text, vars) => fill(text, vars),
  fmtDate: (value, opts, enLocale) => formatDate(value, opts, enLocale),
};

export const I18nContext = createContext<I18nValue | null>(null);

/** Translation for shared UI primitives that may render outside I18nProvider. */
export function useUiText(): { tx: Tr } {
  return { tx: enTr };
}

export function useI18n(): I18nValue {
  return useContext(I18nContext) ?? EN_I18N;
}
