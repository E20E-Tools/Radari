import { useState, type ReactNode } from "react";
import { SearchContext } from "./radar-search";

/** Holds the header search box value so the radar page can filter on it. */
export function RadarSearchProvider({ children }: { children: ReactNode }) {
  const [query, setQuery] = useState("");
  return <SearchContext.Provider value={{ query, setQuery }}>{children}</SearchContext.Provider>;
}
