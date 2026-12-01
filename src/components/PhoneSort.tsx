import { useId } from "react";
import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";
import { useI18n } from "@/lib/i18n";

/**
 * Sort control for a `.table-stack` table on phones, where the header row (and its sort buttons)
 * is hidden and rows show as cards. Same breakpoint as the cards (below `sm`).
 */
export function PhoneSort<C extends string>({
  options,
  col,
  asc,
  onChange,
}: {
  options: { value: C; label: string }[];
  col: C;
  asc: boolean;
  onChange: (col: C, asc: boolean) => void;
}) {
  const { tx } = useI18n();
  const id = useId();
  const Icon = asc ? ArrowUpNarrowWide : ArrowDownWideNarrow;
  return (
    <div className="flex items-center gap-2 text-sm sm:hidden">
      <label htmlFor={id} className="text-muted-foreground">
        {tx("Sort by")}
      </label>
      <select
        id={id}
        value={col}
        onChange={(e) => onChange(e.target.value as C, true)}
        className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => onChange(col, !asc)}
        aria-label={
          asc ? tx("Ascending, switch to descending") : tx("Descending, switch to ascending")
        }
        className="inline-flex h-9 items-center gap-1 rounded-md border border-input bg-background px-2.5"
      >
        <Icon className="size-4" aria-hidden />
        <span aria-hidden>{asc ? tx("Ascending") : tx("Descending")}</span>
      </button>
    </div>
  );
}
