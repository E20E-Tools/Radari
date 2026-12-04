import { riyadhToday } from "@/lib/riyadh-date";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Flag,
  Gavel,
  MessageSquareText,
  ShieldCheck,
  ClipboardCheck,
  FileText,
  type LucideIcon,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { RING_COLOR_VAR, type RadarItem, type RingId } from "@/lib/radar-types";
import {
  buildJourney,
  durationText,
  journeyFromChanges,
  type ChangeEventRow,
  type JourneyEvent,
  type JourneyKind,
} from "@/lib/tech-journey";
import { getPublicDecisions } from "@/lib/gov.functions";
import { requestsQueryOptions } from "@/lib/requests-query";
import { OUTCOME_LABEL } from "@/lib/gov";
import { kindTitle } from "@/lib/requests";

const ICON: Record<JourneyKind, LucideIcon> = {
  entered: Flag,
  note: MessageSquareText,
  request: FileText,
  decision: Gavel,
  clearance: ShieldCheck,
  review: ClipboardCheck,
};

/** Everything the viewer may see about this technology, as dated events. */
function useJourneyEvents(item: RadarItem): { events: JourneyEvent[]; changes: ChangeEventRow[] } {
  const { user, isAdmin } = useAuth();
  const features = useFeatures();
  const { t } = useI18n();
  const ring = (r: string) => t(`ring.${r}` as never);
  const signedIn = !!user;
  const requests = useQuery({
    ...requestsQueryOptions(!!isAdmin),
    enabled: signedIn && features.allowed("requests"),
    refetchInterval: false,
  });
  const loadDecisions = useServerFn(getPublicDecisions);
  const decisions = useQuery({
    queryKey: ["gov-public-decisions", item.id],
    queryFn: () => loadDecisions({ data: { technologyId: item.id } }),
    enabled: signedIn && features.allowed("governance_committee"),
    retry: false,
    staleTime: 60_000,
  });
  const extra = useQuery({
    queryKey: ["tech-journey-extra", item.id],
    enabled: signedIn,
    staleTime: 60_000,
    queryFn: async () => {
      const [clr, stew, changes] = await Promise.all([
        supabase
          .from("adopt_clearances" as never)
          .select("approved_at,used_at,used_by,note")
          .eq("item_id", item.id),
        supabase
          .from("technology_stewardship")
          .select("last_reviewed")
          .eq("item_id", item.id)
          .maybeSingle(),
        supabase
          .from("radar_change_events")
          .select("created_at,operation,before,after,reason")
          .eq("item_id", item.id)
          .order("created_at", { ascending: true })
          .limit(200),
      ]);
      return {
        clearances: (clr.data ?? []) as {
          used_by: string | null;
          approved_at: string;
          used_at: string | null;
          note: string;
        }[],
        lastReviewed:
          (stew.data as { last_reviewed?: string | null } | null)?.last_reviewed ?? null,
        changes: (changes.data ?? []) as ChangeEventRow[],
      };
    },
  });
  const out: JourneyEvent[] = [];
  for (const r of (requests.data ?? []).filter((x) => x.item_id === item.id)) {
    const p = r.payload as { ring?: string; reason?: string };
    const what = `${kindTitle(r.kind)}${p.ring && r.kind === "move" ? ` to ${ring(p.ring)}` : ""}`;
    out.push({ date: r.created_at, kind: "request", title: `${what}: sent`, detail: p.reason });
    if (r.decided_at && r.status !== "pending" && r.status !== "needs_info")
      out.push({ date: r.decided_at, kind: "request", title: `${what}: ${r.status}` });
  }
  for (const d of decisions.data ?? [])
    out.push({
      date: d.decided_at,
      kind: "decision",
      title: `Committee decision GOV-${d.ref}: ${OUTCOME_LABEL[d.outcome] ?? d.outcome}${d.proposed_ring ? ` → ${ring(d.proposed_ring)}` : ""}`,
      detail: [d.decision, d.conditions && `Conditions: ${d.conditions}`]
        .filter(Boolean)
        .join("\n"),
    });
  for (const c of extra.data?.clearances ?? [])
    out.push({
      date: c.approved_at,
      kind: "clearance",
      title: !c.used_at
        ? "Cleared for Adopt by cybersecurity"
        : c.used_by
          ? "Cleared for Adopt by cybersecurity (used)"
          : "Cleared for Adopt by cybersecurity (replaced)",
      detail: c.note,
    });
  if (extra.data?.lastReviewed)
    out.push({ date: extra.data.lastReviewed, kind: "review", title: "Review completed" });
  return { events: out, changes: extra.data?.changes ?? [] };
}

/** The technology's journey through the radar rings, stage by stage. */
export function TechJourney({ item }: { item: RadarItem }) {
  const { t, tx, tl, fmtDate } = useI18n();
  const { events, changes } = useJourneyEvents(item);
  const merged = journeyFromChanges(item.history ?? [], changes);
  const label = (r: RingId) => t(`ring.${r}` as never);
  const today = riyadhToday();
  const stages = buildJourney(
    merged.history,
    [...events, ...merged.events],
    item.ring,
    today,
    label,
  );
  const date = (d: string) => fmtDate(d, { dateStyle: "medium" }, "en-GB");
  return (
    <div className="space-y-5" data-testid="tech-journey">
      <ol className="flex flex-wrap items-stretch gap-2" aria-label={tx("Stages at a glance")}>
        {stages.map((s, i) => (
          <li key={`${s.ring}-${s.from}`} className="flex items-center gap-2">
            <span
              className={`rounded-lg border px-3 py-2 text-xs ${s.current ? "border-primary bg-primary/10" : "border-border bg-card"}`}
            >
              <span className="flex items-center gap-1.5 font-semibold text-foreground">
                <span
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: RING_COLOR_VAR[s.ring] }}
                  aria-hidden="true"
                />
                {label(s.ring)}
                {s.current && <span className="font-semibold text-foreground">· {tx("now")}</span>}
              </span>
              <span className="block text-muted-foreground">{tl(durationText(s.days))}</span>
            </span>
            {i < stages.length - 1 && (
              <span aria-hidden="true" className="text-muted-foreground">
                →
              </span>
            )}
          </li>
        ))}
      </ol>
      <ol className="space-y-4">
        {stages.map((s, i) => (
          <li
            key={`${s.ring}-${s.from}`}
            className="rounded-xl border border-border bg-card p-4"
            style={{ borderInlineStartWidth: 4, borderInlineStartColor: RING_COLOR_VAR[s.ring] }}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-semibold text-foreground">
                {tx("Stage {n}: {ring}", { n: i + 1, ring: label(s.ring) })}
                {s.current && (
                  <span className="ms-2 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-foreground">
                    {tx("Current stage")}
                  </span>
                )}
              </h3>
              <span className="text-xs text-muted-foreground">
                {date(s.from)} → {s.to ? date(s.to) : tx("today")} · {tl(durationText(s.days))}
              </span>
            </div>
            <ul className="mt-3 space-y-2">
              {s.events.map((e, k) => {
                const Icon = ICON[e.kind];
                return (
                  <li key={k} className="flex gap-2 text-sm">
                    <Icon
                      className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="text-foreground">
                        <span className="text-xs text-muted-foreground">{date(e.date)} · </span>
                        {tl(e.title)}
                      </p>
                      {e.detail && (
                        <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">
                          {e.detail}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}
