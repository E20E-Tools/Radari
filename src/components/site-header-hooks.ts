import { useEffect, type RefObject } from "react";

/** SiteHeader effects, moved unchanged: guest-entry flag, scroll state and the "/" search shortcut. */
export function useGuestEntryListener(key: string, setGuestEntered: (v: boolean) => void) {
  useEffect(() => {
    const read = () => setGuestEntered(sessionStorage.getItem(key) === "1");
    read();
    window.addEventListener("radar-guest-entry", read);
    return () => window.removeEventListener("radar-guest-entry", read);
  }, [key, setGuestEntered]);
}

export function useHeaderScrolled(setScrolled: (v: boolean) => void) {
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [setScrolled]);
}

export function useSlashSearchFocus(searchRef: RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        event.key !== "/" ||
        // Settings has its own "/" shortcut for its section search.
        window.location.pathname.startsWith("/manage") ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (target instanceof HTMLElement &&
          (target.closest("input, textarea, select") || target.isContentEditable))
      )
        return;
      if (searchRef.current && searchRef.current.offsetParent !== null) {
        event.preventDefault();
        searchRef.current.focus();
      }
    };
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, [searchRef]);
}
