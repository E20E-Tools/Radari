/**
 * Shared pieces for the Mission Brief, Decision Dossier and Signal Board looks (quick panel and
 * full technology page). Presentation only: every value comes from the record or the detail model.
 */
import type { ReactNode } from "react";
import { Check, CircleDashed } from "lucide-react";
import { RINGS, RING_COLOR_VAR, type RadarItem, type RingId } from "@/lib/radar-types";
import { readinessSteps } from "@/lib/tech-readiness";
import type { Tone } from "@/lib/tech-look";

/** Half-circle ring gauge: four arcs (adopt outside → hold inside), the current ring marked. */
export function RingArc({
  ring,
  ringLabel,
  size = 280,
}: {
  ring: RingId;
  ringLabel: (r: RingId) => string;
  size?: number;
}) {
  const r0 = 120;
  const step = 26;
  const idx = RINGS.indexOf(ring);
  return (
    <figure className="m-0 flex flex-col items-center gap-2">
      <svg
        viewBox="0 0 280 150"
        width={size}
        height={(size * 150) / 280}
        role="img"
        aria-label={`Ring: ${ringLabel(ring)}, ${idx + 1} of ${RINGS.length}`}
      >
        {RINGS.map((r, i) => {
          const rad = r0 - i * step;
          const on = r === ring;
          return (
            <path
              key={r}
              d={`M ${140 - rad} 140 A ${rad} ${rad} 0 0 1 ${140 + rad} 140`}
              fill="none"
              stroke={RING_COLOR_VAR[r]}
              strokeWidth={on ? 16 : 10}
              strokeOpacity={on ? 1 : 0.28}
              strokeLinecap="round"
            />
          );
        })}
        <circle
          cx={140}
          cy={140 - (r0 - idx * step)}
          r={9}
          fill="oklch(0.2 0.03 160)"
          stroke="white"
          strokeWidth={4}
        />
      </svg>
      <figcaption className="flex gap-3 text-xs">
        {RINGS.map((r) => (
          <span key={r} className={r === ring ? "font-semibold" : "opacity-70"}>
            {ringLabel(r)}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

const TONE_TEXT: Record<Tone, string> = {
  good: "text-card-foreground",
  warn: "text-card-foreground",
  bad: "text-destructive",
  plain: "text-card-foreground",
};
const TONE_DOT: Record<Tone, string> = {
  good: "bg-success",
  warn: "bg-warning",
  bad: "bg-destructive",
  plain: "",
};

/** One vital sign: label, big value, one line of context. */
export function Vital({
  label,
  value,
  note,
  tone = "plain",
  mono = false,
  children,
  className = "",
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: Tone;
  mono?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex min-w-0 flex-col gap-1.5 rounded-2xl border border-border bg-card p-4 text-card-foreground ${className}`}
    >
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <span
        className={`flex items-center gap-2 break-words text-xl font-semibold ${mono ? "tabular-nums" : ""} ${TONE_TEXT[tone]}`}
      >
        {tone !== "plain" && (
          <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-full ${TONE_DOT[tone]}`} />
        )}
        {value}
      </span>
      {children}
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  );
}

export function MeterBar({ percent, tone }: { percent: number; tone: Tone }) {
  const color =
    tone === "bad"
      ? "bg-destructive"
      : tone === "warn"
        ? "bg-warning"
        : tone === "good"
          ? "bg-success"
          : "bg-primary";
  return (
    <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-muted">
      <span className={`block h-full ${color}`} style={{ width: `${percent}%` }} />
    </span>
  );
}

/** "Use it for / Avoid it for / Instead consider" — only the parts the record has. */
export function DecisionTriad({
  item,
  className = "",
  compact = false,
}: {
  item: Pick<RadarItem, "whenToUse" | "whenNotToUse" | "recommendedAlternative">;
  className?: string;
  compact?: boolean;
}) {
  const parts = [
    {
      key: "use",
      label: "Use it for",
      value: item.whenToUse,
      cls: "bg-success/10",
      head: "before:bg-success",
    },
    {
      key: "avoid",
      label: "Avoid it for",
      value: item.whenNotToUse,
      cls: "bg-destructive/10",
      head: "before:bg-destructive",
    },
    {
      key: "alt",
      label: "Instead consider",
      value: item.recommendedAlternative,
      cls: "bg-muted/60",
      head: "before:bg-muted-foreground",
    },
  ].filter((p) => (p.value ?? "").trim());
  if (!parts.length) return null;
  return (
    <div
      className={`grid overflow-hidden rounded-2xl border border-border ${compact ? "" : "md:grid-cols-[repeat(auto-fit,minmax(0,1fr))] md:grid-flow-col"} ${className}`}
    >
      {parts.map((p) => (
        <div key={p.key} className={`min-w-0 p-4 ${p.cls}`}>
          <span
            className={`flex items-center gap-2 text-sm font-semibold text-card-foreground before:size-2.5 before:rounded-full before:content-[''] ${p.head}`}
          >
            {p.label}
          </span>
          <p
            className={`mt-1 whitespace-pre-line break-words text-card-foreground ${compact ? "text-sm" : "text-base"}`}
          >
            {p.value}
          </p>
        </div>
      ))}
    </div>
  );
}

/** Four checks a reader can verify from the record itself. */
export function ReadinessList({ item, compact = false }: { item: RadarItem; compact?: boolean }) {
  const steps = readinessSteps(item);
  const done = steps.filter((s) => s.done).length;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-semibold text-card-foreground">Record readiness</span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {done} of {steps.length} done
        </span>
      </div>
      <div aria-hidden="true" className="grid grid-cols-4 gap-1">
        {steps.map((s) => (
          <span
            key={s.key}
            className={`h-1.5 rounded-full ${s.done ? "bg-success" : "bg-warning/50"}`}
          />
        ))}
      </div>
      {!compact && (
        <ul className="space-y-1.5">
          {steps.map((s) => (
            <li key={s.key} className="flex items-center gap-2 text-sm">
              {s.done ? (
                <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
              ) : (
                <CircleDashed className="size-4 shrink-0 text-warning" aria-hidden="true" />
              )}
              <span className={s.done ? "text-card-foreground" : "text-muted-foreground"}>
                {s.label}
                <span className="sr-only">{s.done ? " (done)" : " (not yet)"}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Initials avatar and name for the owner text ("Name — Title"). */
export function OwnerLine({ owner }: { owner: string | undefined }) {
  const text = (owner ?? "").trim();
  if (!text) return <span className="text-sm text-muted-foreground">No owner recorded</span>;
  const [name, ...rest] = text.split(" — ");
  const initials = (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
      >
        {initials || "?"}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-medium text-card-foreground">{name}</span>
        {rest.length > 0 && (
          <span className="block truncate text-xs text-muted-foreground">{rest.join(" — ")}</span>
        )}
      </span>
    </div>
  );
}
