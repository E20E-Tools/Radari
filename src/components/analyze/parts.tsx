import { useState } from "react";
import { Check, ChevronsUpDown, Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { RING_COLOR_VAR, type RingId } from "@/lib/radar-types";
import { sankeyLayout } from "@/lib/analyze";
import { useI18n } from "@/lib/i18n";

/** Searchable single-choice technology picker (Radix popover + cmdk). */
export function TechCombobox({
  options,
  value,
  onChange,
  placeholder,
  label,
}: {
  options: { id: string; name: string }[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const { tx } = useI18n();
  placeholder ??= tx("Select technology");
  label ??= tx("Technology");
  const current = options.find((o) => o.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-label={label}
          className="h-10 w-full justify-between sm:w-80"
        >
          <span className="truncate">{current?.name ?? placeholder}</span>
          <ChevronsUpDown className="size-4 opacity-60" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(20rem,90vw)] p-0" align="start">
        <Command>
          <CommandInput placeholder={tx("Search technologies…")} />
          <CommandList>
            <CommandEmpty>{tx("No technology found.")}</CommandEmpty>
            {options.map((o) => (
              <CommandItem
                key={o.id}
                value={`${o.name} ${o.id}`}
                onSelect={() => {
                  onChange(o.id);
                  setOpen(false);
                }}
              >
                <Check
                  className={`size-4 ${o.id === value ? "opacity-100" : "opacity-0"}`}
                  aria-hidden="true"
                />
                {o.name}
              </CommandItem>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** Ring-to-ring Sankey: node bars sized by totals, ribbons by count, labelled. Decorative; callers render a text list. */
export function RingSankey({
  flows,
  ringName,
}: {
  flows: { from: RingId; to: RingId; count: number }[];
  ringName: (r: RingId) => string;
}) {
  const H = 260;
  const W = 600;
  const X0 = 120;
  const X1 = W - 120;
  const BAR = 14;
  const { left, right, links } = sankeyLayout(flows, H);
  return (
    <svg viewBox={`0 0 ${W} ${H + 20}`} className="w-full" aria-hidden="true" direction="ltr">
      <g transform="translate(0,10)">
        {links.map((l) => (
          <path
            key={`${l.from}:${l.to}`}
            d={`M ${X0 + BAR} ${l.y0} C ${W / 2} ${l.y0}, ${W / 2} ${l.y1}, ${X1} ${l.y1}`}
            fill="none"
            stroke={RING_COLOR_VAR[l.from]}
            strokeOpacity="0.45"
            strokeWidth={Math.max(1.5, l.w)}
          >
            <title>
              {ringName(l.from)} → {ringName(l.to)}: {l.count}
            </title>
          </path>
        ))}
        {[
          { nodes: left, x: X0, anchor: "end" as const, tx: X0 - 8 },
          { nodes: right, x: X1, anchor: "start" as const, tx: X1 + BAR + 8 },
        ].map((side) =>
          side.nodes
            .filter((n) => n.value > 0)
            .map((n) => (
              <g key={`${side.x}:${n.ring}`}>
                <rect
                  x={side.x}
                  y={n.y}
                  width={BAR}
                  height={Math.max(2, n.h)}
                  rx="3"
                  fill={RING_COLOR_VAR[n.ring]}
                />
                <text
                  x={side.tx}
                  y={n.y + n.h / 2 + 4}
                  textAnchor={side.anchor}
                  fontSize="13"
                  fill="var(--foreground)"
                >
                  {ringName(n.ring)} · {n.value}
                </text>
              </g>
            )),
        )}
      </g>
    </svg>
  );
}

/** Small "i" button with an explanatory tooltip (keyboard focusable). */
export function InfoTip({ text }: { text: string }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={text}
            className="touch-hit inline-grid size-6 place-items-center rounded-full text-muted-foreground hover:text-foreground"
          >
            <Info className="size-3.5" aria-hidden="true" />
          </button>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs text-xs">{text}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
