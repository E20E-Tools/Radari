import { createContext, useContext } from "react";

interface SearchValue {
  query: string;
  setQuery: (q: string) => void;
}

export const SearchContext = createContext<SearchValue | null>(null);

export function useRadarSearch() {
  const ctx = useContext(SearchContext);
  if (!ctx) throw new Error("useRadarSearch must be used inside RadarSearchProvider");
  return ctx;
}

/** True when a technology matches the free-text query (name, tags, text). */
export function matchesQuery(
  item: {
    name: string;
    description: string;
    rationale: string;
    tags: string[];
  },
  query: string,
) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.name, item.description, item.rationale, ...item.tags]
    .join(" ")
    .toLowerCase()
    .includes(q);
}
