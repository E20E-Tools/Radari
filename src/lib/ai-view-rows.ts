import type { Category, RadarItem } from "./radar-types";

/**
 * Radar rows for the AI report/dashboard builder (review 2026-11-27 M4), read with the caller's own
 * session: full items for role holders (RLS on `radar_items`), else the public mirror.
 *
 * A failed read never looks like a complete answer: `incomplete` is set when any page fails, when
 * the settings read fails (quadrant names), or when the row cap is reached. The public mirror is
 * used only when `radar_items` really returned no rows, never after an error, so a role holder's
 * fault cannot silently swap in the narrower public data.
 */
export const VIEW_PAGE_SIZE = 1000;
export const VIEW_ROW_CAP = 20_000;

type PageResult = { data: unknown[] | null; error: unknown };
export interface ViewRowsClient {
  from(table: "radar_items" | "radar_items_public"): {
    select(columns: string): {
      order(column: string): { range(from: number, to: number): PromiseLike<PageResult> };
    };
  };
  rpc(fn: "radar_config_public"): PromiseLike<{ data: unknown; error: unknown }>;
}

export interface VisibleRows {
  items: RadarItem[];
  categories: Category[];
  /** True when some rows or labels could not be read; the view is then not the full picture. */
  incomplete: boolean;
}

/** Shown wherever a view is displayed while `incomplete` is set. */
export const INCOMPLETE_VIEW_TEXT =
  "Some radar data could not be read, so this view may be incomplete. Try again in a moment.";

async function readTable(client: ViewRowsClient, table: "radar_items" | "radar_items_public") {
  const items: RadarItem[] = [];
  for (let start = 0; start < VIEW_ROW_CAP; start += VIEW_PAGE_SIZE) {
    let page: PageResult;
    try {
      page = await client
        .from(table)
        .select("id,data")
        .order("id")
        .range(start, start + VIEW_PAGE_SIZE - 1);
    } catch {
      return { items, failed: true };
    }
    if (page.error) return { items, failed: true };
    const data = Array.isArray(page.data) ? page.data : [];
    for (const raw of data) {
      const r = raw as { id?: unknown; data?: RadarItem | null };
      if (r?.data && typeof r.data === "object" && typeof r.data.name === "string")
        items.push({ ...r.data, id: r.data.id ?? String(r.id), history: r.data.history ?? [] });
    }
    if (data.length < VIEW_PAGE_SIZE) return { items, failed: false };
  }
  // Every page was full up to the cap: more rows may exist than were read.
  return { items, failed: true };
}

async function readCategories(client: ViewRowsClient) {
  try {
    const { data, error } = await client.rpc("radar_config_public");
    if (error) return { categories: [] as Category[], failed: true };
    const rows = (Array.isArray(data) ? data : []) as { key?: unknown; value?: unknown }[];
    const cats = rows.find((r) => r?.key === "categories")?.value;
    return { categories: Array.isArray(cats) ? (cats as Category[]) : [], failed: false };
  } catch {
    return { categories: [] as Category[], failed: true };
  }
}

export async function loadVisibleRows(client: ViewRowsClient): Promise<VisibleRows> {
  const [own, cfg] = await Promise.all([readTable(client, "radar_items"), readCategories(client)]);
  if (own.failed || own.items.length > 0)
    return { items: own.items, categories: cfg.categories, incomplete: own.failed || cfg.failed };
  const pub = await readTable(client, "radar_items_public");
  return { items: pub.items, categories: cfg.categories, incomplete: pub.failed || cfg.failed };
}
