import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { isFeatureAllowed } from "@/lib/features";
import { visibleSections } from "@/lib/manage-sections";
import { askAssistant } from "@/lib/assistant-prompt";
import { OPEN_PALETTE_EVENT } from "@/lib/shortcuts";
import { AiSearchGroup } from "@/components/ai-tools/AiSearchGroup";
import { useNavigate } from "@tanstack/react-router";
import {
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
} from "./ui/command";
import { Button } from "./ui/button";
import { useRadarStore } from "@/lib/radar-store";
import { suggest } from "@/lib/search";
import { RING_COLOR_VAR } from "@/lib/radar-types";

export function CommandPalette({
  destinations,
  open: controlled,
  onOpenChange,
  returnFocus,
}: {
  destinations: { to: string; label: string }[];
  /** Controlled by the header search field; then no separate trigger chip is shown. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  returnFocus?: () => void;
}) {
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const latestOpen = useRef(open);
  latestOpen.current = open;
  const setOpen = (v: boolean | ((p: boolean) => boolean)) => {
    const next = typeof v === "function" ? v(latestOpen.current) : v;
    if (onOpenChange) onOpenChange(next);
    else setOwn(next);
  };
  const setOpenRef = useRef(setOpen);
  setOpenRef.current = setOpen;
  const [query, setQuery] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const { items } = useRadarStore();
  const navigate = useNavigate();
  const { user, isAdmin, canEdit } = useAuth();
  const features = useFeatures();
  // Same visibility rules as the settings sidebar: nobody is offered a section they cannot open.
  const settings = useMemo(
    () =>
      visibleSections({
        signedIn: Boolean(user),
        isAdmin,
        canEdit,
        allowed: (k: string) => isFeatureAllowed(k, features.flags, features.role),
      }),
    [user, isAdmin, canEdit, features.flags, features.role],
  );
  const actions = [
    ...(user && features.allowed("requests")
      ? [
          {
            id: "new-request",
            label: "Request a new technology",
            go: () => void navigate({ to: "/requests", search: { item: "", tab: "new" } }),
          },
        ]
      : []),
    ...(user && features.allowed("ai_assistant")
      ? [
          {
            id: "ask-archy",
            label: query.trim() ? `Ask Archy: “${query.trim()}”` : "Ask Archy",
            go: () => askAssistant(query.trim()),
          },
        ]
      : []),
    ...(features.allowed("compare")
      ? [
          {
            id: "compare",
            label: "Compare technologies",
            go: () => void navigate({ to: "/compare" }),
          },
        ]
      : []),
  ];
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpenRef.current((v) => !v);
      }
    };
    const openNow = () => setOpenRef.current(true);
    window.addEventListener("keydown", key);
    window.addEventListener(OPEN_PALETTE_EVENT, openNow);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener(OPEN_PALETTE_EVENT, openNow);
    };
  }, []);
  const close = (value: boolean) => {
    setOpen(value);
    if (!value) {
      setQuery("");
      requestAnimationFrame(() => (returnFocus ? returnFocus() : trigger.current?.focus()));
    }
  };
  const run = (action: () => void) => {
    close(false);
    action();
  };
  const matches = suggest(items, query, 8);
  const technologies = (
    query ? items.filter((i) => matches.some((m) => m === i.name || i.tags.includes(m))) : items
  ).slice(0, 8);
  const highlight = (label: string) => {
    const at = label.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
    return !query || at < 0 ? (
      label
    ) : (
      <>
        {label.slice(0, at)}
        <mark>{label.slice(at, at + query.length)}</mark>
        {label.slice(at + query.length)}
      </>
    );
  };
  return (
    <>
      {controlled === undefined && (
        <Button
          ref={trigger}
          variant="outline"
          size="sm"
          className="hidden sm:inline-flex"
          onClick={() => setOpen(true)}
          aria-label={"Quick finder"}
        >
          <kbd>Ctrl K</kbd>
        </Button>
      )}
      <CommandDialog open={open} onOpenChange={close}>
        <div dir={"ltr"}>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={"Find technologies, pages, actions…"}
          />
          <CommandList>
            {query.trim().length < 3 && <CommandEmpty>{"No results"}</CommandEmpty>}
            <CommandGroup heading={"Technologies"}>
              {technologies.map((i) => (
                <CommandItem
                  key={i.id}
                  value={`${i.name} ${(i.tags ?? []).join(" ")}`}
                  onSelect={() =>
                    run(() => {
                      void navigate({ to: "/tech/$itemId", params: { itemId: i.id } });
                    })
                  }
                >
                  <span
                    aria-hidden
                    className="me-2 size-2 rounded-full"
                    style={{ backgroundColor: RING_COLOR_VAR[i.ring] }}
                  />
                  {highlight(i.name)}
                </CommandItem>
              ))}
            </CommandGroup>
            <AiSearchGroup
              query={query}
              items={items}
              onOpen={(id) =>
                run(() => {
                  void navigate({ to: "/tech/$itemId", params: { itemId: id } });
                })
              }
            />
            {actions.length > 0 && (
              <CommandGroup heading={"Actions"}>
                {actions.map((a) => (
                  <CommandItem
                    key={a.id}
                    value={`${a.id} ${a.label} ${a.id === "ask-archy" ? query : ""}`}
                    onSelect={() => run(a.go)}
                  >
                    {a.label}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {settings.length > 0 && (
              <CommandGroup heading={"Settings"}>
                {settings.map((s) => (
                  <CommandItem
                    key={s.id}
                    value={`settings ${s.title} ${s.keywords.join(" ")}`}
                    onSelect={() =>
                      run(() => {
                        void navigate({ to: "/manage", search: { section: s.id } as never });
                      })
                    }
                  >
                    <span className="text-muted-foreground">{"Settings ›"}</span>
                    {highlight(s.title)}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup heading={"Go to"}>
              {destinations.map((d) => (
                <CommandItem
                  key={d.to}
                  value={d.label}
                  onSelect={() =>
                    run(() => {
                      void navigate({ to: d.to });
                    })
                  }
                >
                  {highlight(d.label)}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </div>
      </CommandDialog>
    </>
  );
}
