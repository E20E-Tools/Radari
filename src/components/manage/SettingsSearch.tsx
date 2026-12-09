import { useI18n } from "@/lib/i18n";
import { useEffect, useId, useRef, useState, type Ref } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  filterSections,
  resolveTab,
  searchSettings,
  settingPath,
  type ManageSectionDef,
} from "@/lib/manage-sections";

export function SettingsSearch({
  sections,
  query,
  setQuery,
  inputRef,
  onGo,
}: {
  sections: ManageSectionDef[];
  query: string;
  setQuery: (q: string) => void;
  inputRef: Ref<HTMLInputElement>;
  onGo: (section: string, tab?: string, anchor?: string) => void;
}) {
  const { tl, tx } = useI18n();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const matches = [
    ...searchSettings(sections, query, tl)
      .slice(0, 8)
      .map((e) => ({ ...e, description: settingPath(sections, e, tl) })),
    ...filterSections(sections, query, tl)
      .slice(0, 6)
      .map((s) => ({
        label: s.title,
        section: s.id,
        tab: undefined,
        anchor: undefined,
        description: tl(s.description),
      })),
  ];
  const seen = new Set<string>();
  const entries = matches.filter((entry) => {
    const section = sections.find((candidate) => candidate.id === entry.section) ?? null;
    const destination = `${entry.section}:${resolveTab(section, entry.tab) ?? ""}#${entry.anchor ?? ""}`;
    if (seen.has(destination)) return false;
    seen.add(destination);
    return true;
  });
  const show = open && query.trim().length > 0;
  const index = active >= entries.length ? -1 : active;
  const close = () => {
    setOpen(false);
    setActive(-1);
  };
  const choose = (i: number) => {
    const entry = entries[i];
    if (!entry) return;
    close();
    onGo(entry.section, entry.tab, entry.anchor);
  };
  useEffect(() => {
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !root.current?.contains(e.target)) {
        setOpen(false);
        setActive(-1);
      }
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  useEffect(() => {
    if (show && index >= 0)
      document.getElementById(`${id}-option-${index}`)?.scrollIntoView({ block: "nearest" });
  }, [index, show, id]);
  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <label className="relative block">
        <span className="sr-only">{tx("Search all settings")}</span>
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={show}
          aria-controls={`${id}-results`}
          aria-activedescendant={show && index >= 0 ? `${id}-option-${index}` : undefined}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              if (entries.length)
                setActive(
                  e.key === "ArrowDown"
                    ? (index + 1) % entries.length
                    : index <= 0
                      ? entries.length - 1
                      : index - 1,
                );
            }
            if (e.key === "Enter" && show && entries.length) {
              e.preventDefault();
              choose(index < 0 ? 0 : index);
            }
          }}
          placeholder={tx("Search settings — logo, MFA, webhooks, AI limit…")}
          className="h-11 w-full rounded-lg border border-input bg-card ps-9 pe-9 text-sm text-card-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        />
        <kbd className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 rounded border border-border px-1.5 text-xs text-muted-foreground">
          /
        </kbd>
      </label>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {show
          ? entries.length === 1
            ? tx("1 result")
            : tx("{n} results", { n: entries.length })
          : ""}
      </span>
      {show && (
        <div
          id={`${id}-results`}
          role="listbox"
          aria-label={tx("Settings search results")}
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-96 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {!entries.length && (
            <p className="px-3 py-3 text-sm text-muted-foreground">
              {tx("No settings match “{query}”.", { query })}
            </p>
          )}
          {entries.map((e, i) => (
            <Button
              key={`${e.section}-${e.label}-${i}`}
              id={`${id}-option-${i}`}
              variant="ghost"
              role="option"
              aria-selected={i === index}
              tabIndex={-1}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => choose(i)}
              className={`flex h-auto min-h-10 w-full items-start justify-between gap-2 whitespace-normal rounded-md px-3 py-2 text-start text-sm ${i === index ? "bg-accent text-accent-foreground" : ""}`}
            >
              <span className="min-w-0 break-words">{tl(e.label)}</span>
              <span className="min-w-0 text-xs opacity-90">{e.description}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
