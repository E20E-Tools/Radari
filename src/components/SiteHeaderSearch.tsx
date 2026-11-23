import type { RefObject } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

/** Header radar search (desktop field and mobile-sheet field); markup unchanged from SiteHeader. */
export function HeaderSearchField({
  mobile,
  inputRef,
  query,
  setQuery,
  onSubmit,
  onOpenFinder,
}: {
  mobile: boolean;
  inputRef: RefObject<HTMLInputElement | null> | undefined;
  query: string;
  setQuery: (q: string) => void;
  onSubmit: () => void;
  onOpenFinder: () => void;
}) {
  const { t, tx } = useI18n();
  return (
    <form
      role="search"
      className={mobile ? "relative" : "@container relative min-w-10 flex-1 lg:max-w-60"}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={inputRef}
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-label={t("search")}
        aria-keyshortcuts="/ Control+K Meta+K"
        placeholder={tx("Search radar")}
        className={`w-full rounded-full border border-input bg-background/70 ps-8 text-sm outline-none transition-colors placeholder:text-muted-foreground focus:border-primary focus:bg-background ${
          mobile ? "h-11 pe-10" : "h-9 pe-9 @[14.5rem]:pe-24"
        }`}
      />
      {query ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute end-1 top-1/2 -translate-y-1/2 rounded-full"
          onClick={() => setQuery("")}
          aria-label={tx("Clear search")}
        >
          <X />
        </Button>
      ) : (
        !mobile && (
          <span className="absolute end-1.5 top-1/2 hidden -translate-y-1/2 items-center gap-1 @[14.5rem]:flex">
            <kbd className="pointer-events-none rounded border border-border bg-muted/60 px-1.5 text-xs text-muted-foreground">
              /
            </kbd>
            <button
              type="button"
              onClick={onOpenFinder}
              aria-label={tx("Open quick finder (Ctrl K or ⌘K)")}
              className="inline-flex min-h-6 items-center rounded border border-border bg-muted/60 px-1.5 text-xs text-muted-foreground hover:border-primary hover:text-foreground"
            >
              Ctrl K / ⌘K
            </button>
          </span>
        )
      )}
    </form>
  );
}
