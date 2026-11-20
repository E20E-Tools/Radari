import { useState } from "react";
import { TechFeedback } from "@/components/TechFeedback";
import { Link } from "@tanstack/react-router";
import {
  Bell,
  BellRing,
  ChevronDown,
  ExternalLink,
  GitPullRequestArrow,
  Link2,
  MessageCircleQuestion,
  Pencil,
  Settings2,
} from "lucide-react";
import { askAssistantAbout } from "@/lib/assistant-prompt";
import { copyTechLink } from "@/lib/copy-tech-link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FeatureGate } from "@/lib/feature-provider";
import { useFollows } from "@/lib/follows";
import { RING_COLOR_VAR } from "@/lib/radar-types";
import { RING_ORDER } from "@/lib/tech-summary";
import { IndicatorBadges, sectionHeading, type LayoutProps } from "./parts";
import type { ItemDetailModel } from "./use-item-detail-model";

export type QuickVariant = "plain" | "hud" | "glass" | "bento";

/** Compact Adopt→Hold indicator with the current ring highlighted. */
export function RingSteps({ m, className = "" }: { m: ItemDetailModel; className?: string }) {
  const at = RING_ORDER.indexOf(m.current.ring);
  return (
    <ol
      className={`grid grid-cols-4 gap-1 ${className}`}
      aria-label={m.tx("Ring position: {ring} ({n} of 4)", {
        ring: m.ringLabel(m.current.ring),
        n: at + 1,
      })}
    >
      {RING_ORDER.map((r) => {
        const on = r === m.current.ring;
        return (
          <li key={r} aria-current={on ? "step" : undefined} className="min-w-0">
            <span
              aria-hidden
              className="block h-1.5 rounded-full"
              style={{
                backgroundColor: RING_COLOR_VAR[r],
                opacity: on ? 1 : 0.25,
              }}
            />
            <span
              className={`mt-1 block truncate text-center text-[10px] uppercase tracking-wider ${
                on ? "font-bold text-foreground" : "text-muted-foreground"
              }`}
            >
              {m.ringLabel(r)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The ring decision in one tinted panel: sentence, Adopt→Hold position, attention chips. */
export function VerdictLine({ m, steps = true }: { m: ItemDetailModel; steps?: boolean }) {
  return (
    <section
      aria-label={m.tx("Verdict")}
      className="rounded-xl p-4"
      style={{ background: `color-mix(in oklab, ${m.ringColor} 10%, var(--card))` }}
    >
      <p className="text-base font-medium leading-snug text-card-foreground">{m.verdict}</p>
      {steps && <RingSteps m={m} className="mt-3 max-w-sm" />}
      <IndicatorBadges m={m} className="mt-3" />
    </section>
  );
}

/** What the technology is: the overview as the lead line under the title, clamped to two lines. */
export function OverviewLead({ m }: { m: ItemDetailModel }) {
  const [open, setOpen] = useState(false);
  const text = m.overview.text === "Not provided" ? "" : m.overview.text;
  if (!text) return null;
  const long = text.length > 160 || text.split("\n").length > 2;
  return (
    <div className="text-start">
      <p
        lang={m.overview.lang}
        className={`whitespace-pre-line break-words text-base leading-relaxed text-muted-foreground ${
          long && !open ? "line-clamp-2" : ""
        } print:line-clamp-none`}
      >
        {text}
      </p>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="min-h-9 text-sm font-medium text-primary print:hidden"
        >
          {open ? m.tx("Show less") : m.tx("Show more")}
        </button>
      )}
    </div>
  );
}

export function ShouldUse({ m }: { m: ItemDetailModel }) {
  const { fields, useRationale } = m.should;
  if (!fields.length && !useRationale) return null;
  return (
    <section className="text-start">
      <h3 className={sectionHeading}>{m.tx("Should I use it?")}</h3>
      {fields.length ? (
        <dl className="mt-2 divide-y divide-border/70">
          {fields.map((f) => (
            <div
              key={f.key}
              className="grid gap-1 py-2 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"
            >
              <dt className="text-sm text-muted-foreground">{m.tx(f.label)}</dt>
              <dd className="whitespace-pre-line break-words text-sm text-card-foreground">
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p
          lang={m.rationale.lang}
          className="mt-2 whitespace-pre-line break-words text-sm text-card-foreground"
        >
          {m.rationale.text}
        </p>
      )}
    </section>
  );
}

export function CompactFacts({ m, tiles = false }: { m: ItemDetailModel; tiles?: boolean }) {
  if (!m.summaryFacts.length && !m.missingLine) return null;
  return (
    <section className="text-start">
      <h3 className={sectionHeading}>{m.tx("At a glance")}</h3>
      {m.summaryFacts.length > 0 && (
        <dl className={`mt-2 grid gap-x-6 gap-y-3 ${tiles ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
          {m.summaryFacts.map((f) => (
            <div key={f.key} className="min-w-0">
              <dt className="text-sm text-muted-foreground">{m.tx(f.label)}</dt>
              <dd
                className="min-w-0 truncate text-sm font-medium text-card-foreground"
                title={f.value}
              >
                {f.key === "docs" && f.url ? (
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                  >
                    {m.tx("Open documentation")} <ExternalLink className="size-3" />
                  </a>
                ) : f.key === "review" && m.reviewCountdown ? (
                  <>
                    {f.value}{" "}
                    <span
                      className={
                        m.reviewDays !== null && m.reviewDays < 0
                          ? "text-destructive"
                          : "text-muted-foreground"
                      }
                    >
                      ({m.reviewCountdown})
                    </span>
                  </>
                ) : (
                  f.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {m.missingLine && m.actions.edit && (
        <button
          type="button"
          onClick={m.startEdit}
          className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline print:hidden"
        >
          <Pencil className="size-3" aria-hidden />
          {m.missingLine}
        </button>
      )}
    </section>
  );
}

export function OverviewClamp({ m }: { m: ItemDetailModel }) {
  const [open, setOpen] = useState(false);
  const text = m.overview.text === "Not provided" ? "" : m.overview.text;
  if (!text) return null;
  const long = text.length > 220 || text.split("\n").length > 3;
  return (
    <section className="text-start">
      <h3 className={sectionHeading}>{m.t("overview")}</h3>
      <p
        lang={m.overview.lang}
        className={`mt-2 whitespace-pre-line break-words text-sm leading-relaxed text-card-foreground ${
          long && !open ? "line-clamp-3" : ""
        } print:line-clamp-none`}
      >
        {text}
      </p>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="mt-1 min-h-11 text-xs font-semibold text-primary print:hidden"
        >
          {open ? m.tx("Show less") : m.tx("Show more")}
        </button>
      )}
    </section>
  );
}

export function LastChangeLine({ m, onClose }: LayoutProps) {
  const c = m.lastChange;
  if (!c) return null;
  return (
    <section className="text-start text-sm">
      <h3 className={sectionHeading}>{m.tx("Last change")}</h3>
      <p className="mt-1 break-words text-card-foreground">
        <span className="font-medium">{c.date}</span>
        {" · "}
        {c.from ? `${m.ringLabel(c.from)} ${"→"} ${m.ringLabel(c.to)}` : m.ringLabel(c.to)}
        {c.note && <span className="text-muted-foreground"> · {c.note}</span>}{" "}
        <Link
          to="/tech/$itemId"
          params={{ itemId: m.current.id }}
          hash="governance"
          onClick={onClose}
          className="whitespace-nowrap font-medium text-primary underline-offset-2 hover:underline print:hidden"
        >
          {m.tx("Full timeline")}
        </Link>
      </p>
    </section>
  );
}

function FollowButton({ m }: { m: ItemDetailModel }) {
  const { isFollowing, toggle } = useFollows();
  const on = isFollowing(m.current.id);
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      className="min-h-11"
      aria-pressed={on}
      onClick={() => toggle(m.current.id)}
    >
      {on ? <BellRing className="size-4" /> : <Bell className="size-4" />}
      {on ? m.tx("Following") : m.tx("Follow")}
    </Button>
  );
}

/** Edit + Move ring for editors, grouped in one "Manage" menu. Same gates as before. */
export function ManageMenu({ m, size = "sm" }: { m: ItemDetailModel; size?: "sm" | "default" }) {
  if (!m.actions.edit && !m.actions.move && m.accessPending)
    return <Skeleton aria-hidden="true" className="h-11 w-28 rounded-md" />;
  if (!m.actions.edit && !m.actions.move) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size={size} variant="secondary" className="min-h-11">
          <Settings2 className="size-4" />
          {m.tx("Manage")}
          <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {m.actions.edit && (
          <DropdownMenuItem onSelect={m.startEdit} className="min-h-11">
            <Pencil className="size-4" />
            {m.t("editItem")}
          </DropdownMenuItem>
        )}
        {m.actions.move && (
          <>
            {m.actions.edit && <DropdownMenuSeparator />}
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {m.tx("Move ring")}
            </DropdownMenuLabel>
            {RING_ORDER.filter((r) => r !== m.current.ring).map((r) => (
              <DropdownMenuItem key={r} onSelect={() => m.requestMove(r)} className="min-h-11">
                <span
                  aria-hidden
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: RING_COLOR_VAR[r] }}
                />
                {m.tx("Move to {ring}", { ring: m.ringLabel(r) })}
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function QuickActions({ m, onClose, stacked = false }: LayoutProps & { stacked?: boolean }) {
  return (
    <div className={`flex flex-wrap gap-2 print:hidden ${stacked ? "flex-col items-stretch" : ""}`}>
      <Button asChild size="sm" className="min-h-11">
        <Link to="/tech/$itemId" params={{ itemId: m.current.id }} onClick={onClose}>
          {m.tx("Open full page")}
          <ExternalLink className="size-4" />
        </Link>
      </Button>
      {m.actions.requestChange && (
        <Button asChild size="sm" variant="outline" className="min-h-11">
          <Link to="/requests" search={{ item: m.current.id }} onClick={onClose}>
            <GitPullRequestArrow className="size-4" />
            {m.tx("Request change")}
          </Link>
        </Button>
      )}
      {!m.frozen && (
        <FeatureGate feature="follows">
          <FollowButton m={m} />
        </FeatureGate>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="min-h-11"
        onClick={() => void copyTechLink(m.current.id)}
      >
        <Link2 className="size-4" />
        {m.tx("Copy link")}
      </Button>
      {m.actions.askAssistant && (
        <FeatureGate feature="ai_assistant">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-11"
            onClick={() => {
              // Close first: the details dialog traps focus, which would block the chat input.
              onClose();
              askAssistantAbout(m.current.name);
            }}
          >
            <MessageCircleQuestion className="size-4" />
            {m.tx("Ask Archy")}
          </Button>
        </FeatureGate>
      )}
      <ManageMenu m={m} />
    </div>
  );
}

/**
 * Quick panel body, in reading order: what it is → the ring verdict (with attention chips) →
 * should I use it → at a glance → last change → actions. Layouts provide the header; every
 * layout uses the site theme. `bento` only lays the same sections out in two columns.
 */
export function QuickBody({
  m,
  onClose,
  variant = "plain",
  steps = true,
}: LayoutProps & { variant?: QuickVariant; steps?: boolean }) {
  const grid = variant === "bento" || variant === "hud";
  const wrap = grid ? "grid grid-cols-1 gap-5 md:grid-cols-2" : "space-y-5";
  const full = grid ? "md:col-span-2" : "";
  return (
    <div className={wrap}>
      <div className={full}>
        <OverviewLead m={m} />
      </div>
      <div className={full}>
        <VerdictLine m={m} steps={steps} />
      </div>
      {(m.should.fields.length > 0 || m.should.useRationale) && (
        <div className={full}>
          <ShouldUse m={m} />
        </div>
      )}
      {(m.summaryFacts.length > 0 || m.missingLine) && (
        <div className={full}>
          <CompactFacts m={m} tiles={grid} />
        </div>
      )}
      {m.lastChange && (
        <div className={full}>
          <LastChangeLine m={m} onClose={onClose} />
        </div>
      )}
      <div className={`border-t border-border pt-4 ${full}`}>
        <QuickActions m={m} onClose={onClose} />
      </div>
      {!m.frozen && <TechFeedback itemId={m.current.id} className={full} />}
    </div>
  );
}
