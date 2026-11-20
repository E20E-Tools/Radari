import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Sparkles } from "lucide-react";
import { CommandGroup, CommandItem } from "@/components/ui/command";
import { aiSearch } from "@/lib/ai-tools.functions";
import type { AiSearchResult } from "@/lib/ai-tools";
import { useAuth } from "@/lib/auth";
import { FeatureGate } from "@/lib/feature-provider";
import { RING_COLOR_VAR, type RadarItem } from "@/lib/radar-types";
import { useI18n } from "@/lib/i18n";
import { useAiTool } from "./use-ai-tool";

/**
 * Quick finder: "Ask AI" turns a plain-language question into matching radar technologies.
 * Runs only when chosen (never while typing); results are links, nothing is stored.
 */
export function AiSearchGroup({
  query,
  items,
  onOpen,
}: {
  query: string;
  items: RadarItem[];
  onOpen: (id: string) => void;
}) {
  const { user } = useAuth();
  if (!user || query.trim().length < 3) return null;
  return (
    <FeatureGate feature="ai_assistant">
      <Inner query={query.trim()} items={items} onOpen={onOpen} />
    </FeatureGate>
  );
}

function Inner({
  query,
  items,
  onOpen,
}: {
  query: string;
  items: RadarItem[];
  onOpen: (id: string) => void;
}) {
  const { tx } = useI18n();
  const tool = useAiTool<{ q: string }, AiSearchResult>(useServerFn(aiSearch) as never);
  const [asked, setAsked] = useState("");
  // A changed question clears the old answer.
  useEffect(() => {
    if (asked && asked !== query) {
      tool.reset();
      setAsked("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the query matters
  }, [query]);
  const byName = new Map(items.map((i) => [i.name.toLowerCase(), i]));
  const found = (tool.value?.matches ?? [])
    .map((m) => ({ m, item: byName.get(m.name.toLowerCase()) }))
    .filter((x): x is { m: { name: string; why: string }; item: RadarItem } => !!x.item);
  return (
    <CommandGroup heading={tx("Ask AI")}>
      {!tool.value && (
        <CommandItem
          value={`${query} ask ai`}
          disabled={tool.busy}
          onSelect={() => {
            setAsked(query);
            void tool.run({ q: query });
          }}
        >
          {tool.busy ? (
            <Loader2 className="me-2 size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <Sparkles className="me-2 size-4 text-primary" aria-hidden />
          )}
          {tool.busy ? tx("Searching…") : tx("Ask AI: “{q}”", { q: query })}
        </CommandItem>
      )}
      {tool.error && (
        <CommandItem value={`${query} ai error`} disabled>
          <span className="text-destructive">{tool.error}</span>
        </CommandItem>
      )}
      {tool.value && (
        <CommandItem value={`${query} ai answer`} disabled>
          <span className="whitespace-normal text-xs text-muted-foreground">
            {tool.value.answer}
          </span>
        </CommandItem>
      )}
      {found.map(({ m, item }) => (
        <CommandItem
          key={item.id}
          value={`${query} ai ${item.name}`}
          onSelect={() => onOpen(item.id)}
        >
          <span
            aria-hidden
            className="me-2 size-2 shrink-0 rounded-full"
            style={{ backgroundColor: RING_COLOR_VAR[item.ring] }}
          />
          <span className="min-w-0">
            <span className="block font-medium">{item.name}</span>
            <span className="block whitespace-normal text-xs text-muted-foreground">{m.why}</span>
          </span>
        </CommandItem>
      ))}
    </CommandGroup>
  );
}
