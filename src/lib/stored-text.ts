import { useEffect, useState } from "react";

/**
 * Text kept in this tab's session storage while it is being written (a closed dialog or a reload
 * keeps it). Falls back to plain state when storage is unavailable. Call clear() once it is sent.
 */
export function useStoredText(key: string, initial: () => string) {
  const [value, setValue] = useState(() => {
    try {
      const saved = globalThis.sessionStorage?.getItem(key);
      if (saved && saved.trim()) return saved;
    } catch {
      /* storage unavailable */
    }
    return initial();
  });
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        globalThis.sessionStorage?.setItem(key, value);
      } catch {
        /* storage unavailable: the text simply isn't kept */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [key, value]);
  const clear = () => {
    try {
      globalThis.sessionStorage?.removeItem(key);
    } catch {
      /* ignore */
    }
  };
  return [value, setValue, clear] as const;
}
