import { useI18n } from "@/lib/i18n";
import type { Dispatch, SetStateAction } from "react";
import { ReportOptions } from "@/components/ReportOptions";
import { Button } from "@/components/ui/button";
import { REPORT_PARTS, type ReportPart } from "@/lib/report-data";
import { DEFAULT_REPORT_FIELDS, REPORT_FIELDS, type ReportField } from "@/lib/report-filters";

const REPORT_PART_LABELS: Record<ReportPart, string> = {
  radar: "Radar locations",
  technologies: "Technology details",
  summary: "Quadrant summary",
  timeline: "Change history",
  activity: "Admin activity",
};
const labels = REPORT_PART_LABELS;

/** Step 2: which report sections and technology columns to include. */
export function ReportContentsPicker({
  parts,
  setParts,
  fields,
  setFields,
}: {
  parts: ReportPart[];
  setParts: Dispatch<SetStateAction<ReportPart[]>>;
  fields: ReportField[];
  setFields: Dispatch<SetStateAction<ReportField[]>>;
}) {
  const { tx } = useI18n();
  return (
    <ReportOptions
      title={tx("Report contents & columns")}
      summary={tx("{length} sections · {length2} columns", {
        length: parts.length,
        length2: fields.length,
      })}
    >
      <div className="grid gap-6 lg:grid-cols-2 print:hidden">
        <fieldset>
          <legend className="mb-3 text-sm font-semibold">{tx("Report sections")}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-3">
            {REPORT_PARTS.map((part) => (
              <label key={part} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={parts.includes(part)}
                  onChange={(e) =>
                    setParts((prev) =>
                      e.target.checked ? [...prev, part] : prev.filter((p) => p !== part),
                    )
                  }
                />
                {labels[part]}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-3 text-sm font-semibold">{tx("Technology columns")}</legend>
          <div className="mb-3 flex gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setFields(REPORT_FIELDS.map(([key]) => key))}
            >
              {tx("All columns")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFields([...DEFAULT_REPORT_FIELDS])}>
              {tx("Default columns")}
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {REPORT_FIELDS.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={fields.includes(key)}
                  onChange={(e) =>
                    setFields((prev) =>
                      e.target.checked ? [...prev, key] : prev.filter((p) => p !== key),
                    )
                  }
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      </div>
    </ReportOptions>
  );
}
