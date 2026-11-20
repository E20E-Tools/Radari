import { useEffect, useSyncExternalStore } from "react";

/**
 * Personal "Settings style": a visual-only colour design for the Settings page.
 * Applied as `data-settings-style` on the Settings wrapper only, so it never
 * touches the rest of the site, the personal design theme, data or access.
 */
export const SETTINGS_STYLE_IDS = [
  "classic",
  "ocean",
  "midnight",
  "emerald",
  "sunset",
  "royal",
] as const;
export type SettingsStyleId = (typeof SETTINGS_STYLE_IDS)[number];
export const DEFAULT_SETTINGS_STYLE: SettingsStyleId = "classic";

export const SETTINGS_STYLES: {
  id: SettingsStyleId;
  name: string;
  description: string;
  /** Preview swatches: page, card, accent, sidebar (light). */
  swatches: [string, string, string, string];
}[] = [
  {
    id: "classic",
    name: "Classic Neutral",
    description: "Calm greys that follow your current theme.",
    swatches: ["#f4f4f5", "#ffffff", "#3f3f46", "#e4e4e7"],
  },
  {
    id: "ocean",
    name: "Ocean Teal",
    description: "Blue-green, matched to the e20e logo.",
    swatches: ["#eef7f8", "#ffffff", "#0f7680", "#dcefF1"],
  },
  {
    id: "midnight",
    name: "Midnight Indigo",
    description: "Elegant indigo with violet highlights.",
    swatches: ["#f2f1fb", "#ffffff", "#4f46c8", "#1e1b4b"],
  },
  {
    id: "emerald",
    name: "Emerald Glass",
    description: "Emerald tones with translucent glass cards.",
    swatches: ["#e6f6ef", "#ffffffb3", "#0b7a55", "#d3f0e3"],
  },
  {
    id: "sunset",
    name: "Sunset Amber",
    description: "Warm amber and orange.",
    swatches: ["#fbf5ec", "#ffffff", "#b4501a", "#f6e6cf"],
  },
  {
    id: "royal",
    name: "Royal Slate",
    description: "Formal navy with gold accents.",
    swatches: ["#f1f3f7", "#ffffff", "#1f2f5c", "#1a2547"],
  },
];

export function parseSettingsStyle(v: unknown): SettingsStyleId {
  return SETTINGS_STYLE_IDS.includes(v as SettingsStyleId)
    ? (v as SettingsStyleId)
    : DEFAULT_SETTINGS_STYLE;
}

let preview: SettingsStyleId | null = null;
const listeners = new Set<() => void>();
export function previewSettingsStyle(id: SettingsStyleId | null) {
  preview = id;
  listeners.forEach((listener) => listener());
}

export function useSettingsStyle(saved?: unknown): SettingsStyleId {
  const selected = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => preview,
    () => null,
  );
  useEffect(() => {
    previewSettingsStyle(null);
  }, [saved]);
  return selected ?? parseSettingsStyle(saved);
}
