import { riyadhToday } from "@/lib/riyadh-date";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowDownUp, GitCompareArrows } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PhoneSort } from "@/components/PhoneSort";
import { useCategoryLabel } from "@/lib/radar-store";
import { RING_COLOR_VAR, RINGS, type RadarItem } from "@/lib/radar-types";
import { useI18n } from "@/lib/i18n";

type Col = "name" | "section" | "ring" | "status" | "owner" | "review";
const MAX_COMPARE = 4;

/** Sortable table of the filtered technologies; tick up to four to compare side by side. */
export function TechTable({ items }: { items: RadarItem[] }) {
  const { t, tx } = useI18n();
  const label = useCategoryLabel();
  const navigate = useNavigate();
  const [sort, setSort] = useState<{ col: Col; asc: boolean }>({ col: "ring", asc: true });
  const [picked, setPicked] = useState<string[]>([]);
  const value = (i: RadarItem, c: Col): string | number => {
    switch (c) {
      case "name":
        return i.name.toLowerCase();
      case "section":
        return label(i.quadrant).toLowerCase();
      case "ring":
        return RINGS.indexOf(i.ring);
      case "status":
        return i.status;
      case "owner":
        return (i.techChampion ?? "").toLowerCase() || "~";
      case "review":
        return i.nextReviewDate || "9999";
    }
  };
  const rows = useMemo(
    () =>
      [...items].sort((a, b) => {
        const x = value(a, sort.col);
        const y = value(b, sort.col);
        const d = x < y ? -1 : x > y ? 1 : a.name.localeCompare(b.name);
        return sort.asc ? d : -d;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- value depends only on label
    [items, sort, label],
  );
  const today = riyadhToday();
  const head = (c: Col, text: string) => (
    <th
      scope="col"
      aria-sort={sort.col === c ? (sort.asc ? "ascending" : "descending") : "none"}
      className="px-3 py-2 text-start"
    >
      <button
        type="button"
        onClick={() => setSort((s) => ({ col: c, asc: s.col === c ? !s.asc : true }))}
        className="inline-flex items-center gap-1 font-semibold hover:text-primary"
      >
        {text}
        <ArrowDownUp
          className={`size-3 ${sort.col === c ? "text-primary" : "opacity-40"}`}
          aria-hidden
        />
      </button>
    </th>
  );
  return (
    <div className="mt-6 space-y-2">
      <div className="flex min-h-9 flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">
          {picked.length
            ? tx("{n} selected to compare (up to {max})", { n: picked.length, max: MAX_COMPARE })
            : tx("Tick up to {max} technologies to compare them side by side.", {
                max: MAX_COMPARE,
              })}
        </span>
        {picked.length >= 2 && (
          <Button
            size="sm"
            onClick={() => void navigate({ to: "/compare", search: { ids: picked.join(",") } })}
          >
            <GitCompareArrows className="size-4" /> {tx("Compare")}
          </Button>
        )}
        {picked.length > 0 && (
          <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
            {tx("Clear")}
          </Button>
        )}
      </div>
      <PhoneSort
        options={[
          { value: "name", label: tx("Technology") },
          { value: "section", label: tx("Section") },
          { value: "ring", label: t("ring") },
          { value: "status", label: tx("Change") },
          { value: "owner", label: tx("Owner") },
          { value: "review", label: tx("Next review") },
        ]}
        col={sort.col}
        asc={sort.asc}
        onChange={(col, asc) => setSort({ col, asc })}
      />
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="table-stack w-full text-sm">
          <thead className="bg-muted/50">
            <tr>
              <th scope="col" className="w-10 px-3 py-2">
                <span className="sr-only">{tx("Compare")}</span>
              </th>
              {head("name", tx("Technology"))}
              {head("section", tx("Section"))}
              {head("ring", t("ring"))}
              {head("status", tx("Change"))}
              {head("owner", tx("Owner"))}
              {head("review", tx("Next review"))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((i) => {
              const on = picked.includes(i.id);
              const overdue = !!i.nextReviewDate && i.nextReviewDate < today;
              return (
                <tr key={i.id} className={on ? "bg-primary/5" : "hover:bg-muted/40"}>
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      className="size-4"
                      aria-label={tx("Compare {name}", { name: i.name })}
                      checked={on}
                      disabled={!on && picked.length >= MAX_COMPARE}
                      onChange={() =>
                        setPicked((p) => (on ? p.filter((x) => x !== i.id) : [...p, i.id]))
                      }
                    />
                  </td>
                  <td className="px-3 py-2 font-medium">
                    <Link to="/tech/$itemId" params={{ itemId: i.id }} className="hover:underline">
                      {i.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{label(i.quadrant)}</td>
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        aria-hidden
                        className="size-2 rounded-full"
                        style={{ backgroundColor: RING_COLOR_VAR[i.ring] }}
                      />
                      {t(`ring.${i.ring}` as never)}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{t(`status.${i.status}`)}</td>
                  <td className="px-3 py-2 text-muted-foreground">{i.techChampion || "—"}</td>
                  <td
                    className={`px-3 py-2 tabular-nums ${overdue ? "font-medium text-destructive" : "text-muted-foreground"}`}
                  >
                    {i.nextReviewDate || "—"}
                    {overdue && <span className="sr-only"> ({tx("overdue")})</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
