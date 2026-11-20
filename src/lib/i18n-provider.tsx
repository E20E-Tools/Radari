import type { ReactNode } from "react";
import { EN_I18N, I18nContext } from "./i18n";

// English-only interface (owner decision 2026-11-18): no language switch, always LTR.
// Stored or URL language values ("ar" in storage, cookies, profile or ?lang=) are ignored.
export function I18nProvider({ children }: { children: ReactNode }) {
  return <I18nContext.Provider value={EN_I18N}>{children}</I18nContext.Provider>;
}
