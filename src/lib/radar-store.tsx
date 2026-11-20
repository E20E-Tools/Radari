import { createContext, useContext } from "react";
import type { Category, RadarItem, RadarSettings } from "./radar-types";
import type { ReplaceOperation } from "./radar-replace";

export type MutationSource = "manage" | "detail" | "layout" | "import" | "modal";

export interface ReplaceResult {
  snapshot_id: string;
  items: number;
  added: number;
  deleted: number;
  replayed?: boolean;
}

export const DEFAULT_CATEGORIES: Category[] = [
  { id: "platforms", name: "Platforms & Infrastructure" },
  { id: "tools", name: "Tools & DevOps" },
  { id: "data", name: "Data & AI" },
  { id: "languages", name: "Frameworks & Languages" },
];

export const DEFAULT_SETTINGS: RadarSettings = {
  title: "Tech Radar",
  logo: "",
};

export interface StoreValue {
  /** Items as displayed: the "New" status already follows item-status.ts. */
  items: RadarItem[];
  /** Items exactly as stored (backups only); absent in lightweight test stores. */
  storedItems?: RadarItem[];
  categories: Category[];
  settings: RadarSettings;
  /** Sanitized published home layout only; drafts/history use the protected builder read. */
  homeLayout?: import("./home-layout").HomeLayout | null;
  loaded: boolean;
  refresh: () => Promise<void>;
  /** Saved only through the server function; resolves false when refused (stale, invalid, no reason). */
  upsert: (
    item: RadarItem,
    opts?: {
      reason?: string;
      source?: MutationSource;
      /** Revision the edit session started from; a stale draft is refused, never rebased. */
      baseRevision?: number | null;
      /** Always send a create (stable draft id), even if a row with this id has since appeared. */
      create?: boolean;
    },
  ) => Promise<boolean>;
  /** Latest known server revision of an item (capture once when an edit session opens). */
  revisionOf: (id: string) => number | undefined;
  remove: (id: string, reason?: string) => Promise<boolean>;
  /** Atomic server-side replace: validated, snapshotted, all-or-nothing. Resolves to null on failure. */
  replaceAll: (
    items: RadarItem[],
    opts?: { operation?: ReplaceOperation; categories?: Category[]; settings?: RadarSettings },
  ) => Promise<ReplaceResult | null>;
  restoreSnapshot: (id: string) => Promise<ReplaceResult | null>;
  /** Optimistic with rollback; refused if someone else saved first. */
  setCategories: (c: Category[]) => Promise<boolean>;
  setSettings: (s: RadarSettings) => Promise<boolean>;
  /** Item ids with a save in flight (buttons should disable). */
  saving: ReadonlySet<string>;
}

export const StoreContext = createContext<StoreValue | null>(null);

export function useRadarStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useRadarStore must be used inside RadarStoreProvider");
  return ctx;
}

/** Localized label for a category id. */
export function useCategoryLabel() {
  const { categories } = useRadarStore();
  return (id: string) => {
    const c = categories.find((x) => x.id === id);
    if (!c) return id;
    return c.name;
  };
}
