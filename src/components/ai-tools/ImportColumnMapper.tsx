import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { aiMapImportColumns } from "@/lib/ai-tools.functions";
import { IMPORT_TARGETS, type ColumnMapping, type ImportTarget } from "@/lib/ai-tools";
import { FeatureGate } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { AiCard } from "./AiCard";
import { useAiTool } from "./use-ai-tool";

/** Spreadsheet import: map unrecognised columns with AI, then confirm before the file is re-read. */
export function ImportColumnMapper(props: {
  headers: string[];
  unmapped: string[];
  sample: Record<string, unknown>[];
  onMapped: (m: { column: string; field: string }[]) => void;
}) {
  return (
    <FeatureGate feature="ai_insights">
      <Inner {...props} />
    </FeatureGate>
  );
}

function Inner({
  headers,
  unmapped,
  sample,
  onMapped,
}: {
  headers: string[];
  unmapped: string[];
  sample: Record<string, unknown>[];
  onMapped: (m: { column: string; field: string }[]) => void;
}) {
  const { tx } = useI18n();
  const tool = useAiTool<{ headers: string[]; sample: string[][] }, ColumnMapping>(
    useServerFn(aiMapImportColumns) as never,
  );
  const [draft, setDraft] = useState<Record<string, ImportTarget>>({});
  return (
    <AiCard
      title={tx("Map columns with AI")}
      description={tx("{n} columns were not recognised: {list}", {
        n: unmapped.length,
        list: unmapped.slice(0, 8).join(", "),
      })}
      action={tx("Suggest mapping")}
      busy={tool.busy}
      error={tool.error}
      onRun={async () => {
        const v = await tool.run({
          headers: headers.slice(0, 60).map((h) => h.slice(0, 120)),
          sample: sample.map((r) =>
            headers.slice(0, 60).map((h) => String(r[h] ?? "").slice(0, 200)),
          ),
        });
        if (v)
          setDraft(
            Object.fromEntries(
              v.columns.filter((c) => unmapped.includes(c.column)).map((c) => [c.column, c.field]),
            ),
          );
      }}
    >
      {tool.value && (
        <>
          <ul className="space-y-1.5">
            {unmapped.map((h) => (
              <li key={h} className="flex flex-wrap items-center gap-2">
                <span className="min-w-32 font-medium">{h}</span>→
                <select
                  aria-label={tx("Field for {column}", { column: h })}
                  className="h-9 rounded-lg border border-input bg-background px-2"
                  value={draft[h] ?? "ignore"}
                  onChange={(e) => setDraft({ ...draft, [h]: e.target.value as ImportTarget })}
                >
                  {IMPORT_TARGETS.map((f) => (
                    <option key={f} value={f}>
                      {f === "ignore" ? tx("Ignore") : f}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            size="sm"
            onClick={() =>
              onMapped(unmapped.map((column) => ({ column, field: draft[column] ?? "ignore" })))
            }
          >
            {tx("Apply mapping and re-read")}
          </Button>
        </>
      )}
    </AiCard>
  );
}
