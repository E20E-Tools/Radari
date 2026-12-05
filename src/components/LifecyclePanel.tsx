import { riyadhToday } from "@/lib/riyadh-date";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { FeatureGate, useFeatures } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { getLifecycle, saveLifecycleSources } from "@/lib/lifecycle.functions";
import { aiReleaseNotes, type ReleaseNotesResult } from "@/lib/ai-release-notes.functions";
import {
  ECOSYSTEMS,
  LICENCE_CLASS_LABEL,
  advisoryText,
  eolLink,
  findRelease,
  licenceClass,
  osvLink,
  osvPackageLink,
  supportState,
  type LifecycleRow,
  type SupportState,
} from "@/lib/lifecycle";
import { AiCard, BulletList } from "@/components/ai-tools/AiCard";
import { useAiTool } from "@/components/ai-tools/use-ai-tool";

const STATE_LABEL: Record<SupportState, string> = {
  supported: "Supported",
  ending_soon: "Ends within 6 months",
  ended: "End of support",
  no_date: "No end date announced",
  unknown: "Unknown",
};
const STATE_STYLE: Record<SupportState, string> = {
  supported: "text-muted-foreground",
  ending_soon: "font-medium text-amber-700 dark:text-amber-300",
  ended: "font-medium text-destructive",
  no_date: "text-muted-foreground",
  unknown: "text-muted-foreground",
};
const heading = "text-sm font-semibold text-card-foreground";
const link = "inline-flex items-center gap-1 text-primary hover:underline";

/**
 * Lifecycle data for signed-in people (switch `lifecycle_data`): end of support, known advisories
 * and the package licence, looked up by the scheduled job from public sources. The owner, section
 * editors and admins set the lookup sources here; facts are never typed in by hand.
 */
export function LifecyclePanel({ itemId, name }: { itemId: string; name: string }) {
  const { user } = useAuth();
  const features = useFeatures();
  const { tx, fmtDate } = useI18n();
  const load = useServerFn(getLifecycle);
  const on = !!user && features.allowed("lifecycle_data");
  const q = useQuery({
    queryKey: ["lifecycle", itemId],
    queryFn: () => load({ data: { itemId } }),
    enabled: on,
    retry: false,
    staleTime: 60_000,
  });
  if (!on) return null;
  if (q.isPending) return <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>;
  if (!q.data?.ok)
    return (
      <p className="text-sm text-muted-foreground">
        {tx("Lifecycle data is not available right now.")}
      </p>
    );
  const row = q.data.row;
  const day = (v: string | null) => (v ? fmtDate(v, { dateStyle: "medium" }, "en-GB") : "");
  return (
    <section aria-labelledby="lifecycle-heading" className="space-y-5">
      <div>
        <h3 id="lifecycle-heading" className={heading}>
          {tx("Lifecycle")}
        </h3>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {tx(
            "From public sources (endoflife.date, OSV.dev, deps.dev), refreshed by a scheduled check. Verify before you rely on it.",
          )}
        </p>
      </div>
      <EndOfSupport row={row} day={day} />
      <Advisories row={row} day={day} />
      <Licence row={row} day={day} />
      {q.data.canEdit && (
        // Keyed by the saved values so the form resets after a save or refresh.
        <SourcesForm key={sourcesKey(row)} itemId={itemId} row={row} />
      )}
      {q.data.canEdit && row?.release_notes_url && (
        <FeatureGate feature="ai_release_notes">
          <ReleaseNotesCard itemId={itemId} name={name} />
        </FeatureGate>
      )}
    </section>
  );
}

type Day = (v: string | null) => string;
const sourcesKey = (r: LifecycleRow | null) =>
  [r?.eol_product, r?.eol_cycle, r?.package_ecosystem, r?.package_name, r?.release_notes_url].join(
    "|",
  );
const checked = (
  tx: (s: string, v?: Record<string, string>) => string,
  day: Day,
  at: string | null,
) => (at ? tx("Checked {date}.", { date: day(at) }) : tx("Not checked yet."));

function EndOfSupport({ row, day }: { row: LifecycleRow | null; day: Day }) {
  const { tx } = useI18n();
  const today = riyadhToday();
  const releases = row?.eol_releases ?? [];
  const inUse = findRelease(releases, row?.eol_cycle ?? null);
  const state = supportState(inUse, today);
  return (
    <div>
      <h4 className="text-sm font-medium">{tx("End of support")}</h4>
      {!row?.eol_matched ? (
        <p className="mt-1 text-sm text-muted-foreground">
          {row?.eol_error === "not_found"
            ? tx("No matching product on endoflife.date. An editor can set the product name below.")
            : tx("No end-of-support data yet.")}{" "}
          {checked(tx, day, row?.eol_checked_at ?? null)}
        </p>
      ) : (
        <>
          {row.eol_cycle && (
            <p className="mt-1 text-sm">
              {tx("Version in use: {v}", { v: row.eol_cycle })} —{" "}
              <span className={STATE_STYLE[state]}>
                {tx(STATE_LABEL[state])}
                {inUse?.eolFrom ? ` (${day(inUse.eolFrom)})` : ""}
              </span>
            </p>
          )}
          {!row.eol_cycle && (
            <p className="mt-1 text-xs text-muted-foreground">
              {tx(
                "Set the version in use to get reminders 6 and 3 months before its end of support.",
              )}
            </p>
          )}
          <div className="mt-2 overflow-x-auto">
            <table className="table-stack w-full text-left text-sm sm:min-w-[28rem]">
              <caption className="sr-only">
                {tx("{name} versions and end of support", {
                  name: row.eol_label ?? row.eol_matched,
                })}
              </caption>
              <thead className="text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    {tx("Version")}
                  </th>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    {tx("Latest")}
                  </th>
                  <th scope="col" className="py-1 pr-3 font-medium">
                    {tx("Released")}
                  </th>
                  <th scope="col" className="py-1 font-medium">
                    {tx("Support ends")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {releases.slice(0, 8).map((r) => {
                  const s = supportState(r, today);
                  const mine = r === inUse;
                  return (
                    <tr
                      key={r.name}
                      className={`border-t border-border ${mine ? "bg-primary/5" : ""}`}
                    >
                      <th scope="row" className="py-1 pr-3 font-medium">
                        {r.label}
                        {mine && <span className="sr-only"> ({tx("in use")})</span>}
                        {mine && (
                          <Badge variant="secondary" className="ml-2" aria-hidden>
                            {tx("in use")}
                          </Badge>
                        )}
                      </th>
                      <td className="py-1 pr-3">{r.latest ?? ""}</td>
                      <td className="py-1 pr-3">{day(r.releaseDate)}</td>
                      <td className={`py-1 ${STATE_STYLE[s]}`}>
                        {r.eolFrom ? day(r.eolFrom) : tx(STATE_LABEL[s])}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {checked(tx, day, row.eol_checked_at)}{" "}
            <a
              href={eolLink(row.eol_matched)}
              target="_blank"
              rel="noopener noreferrer"
              className={link}
            >
              {tx("All versions on endoflife.date")} <ExternalLink className="size-3" aria-hidden />
            </a>
          </p>
        </>
      )}
    </div>
  );
}

function Advisories({ row, day }: { row: LifecycleRow | null; day: Day }) {
  const { tx } = useI18n();
  if (!row?.package_ecosystem || !row.package_name)
    return (
      <div>
        <h4 className="text-sm font-medium">{tx("Security advisories")}</h4>
        <p className="mt-1 text-sm text-muted-foreground">
          {tx("Not looked up: no package ecosystem and name are set for this technology.")}
        </p>
      </div>
    );
  const ids = row.advisory_ids ?? [];
  return (
    <div>
      <h4 className="text-sm font-medium">
        {tx("Security advisories")}{" "}
        <span className="font-normal text-muted-foreground">
          ({row.package_ecosystem}: {row.package_name})
        </span>
      </h4>
      <p className="mt-1 text-sm">{tx(advisoryText(row.advisory_count, row.advisory_more))}</p>
      {ids.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
          {ids.slice(0, 10).map((id) => (
            <li key={id}>
              <a href={osvLink(id)} target="_blank" rel="noopener noreferrer" className={link}>
                {id} <ExternalLink className="size-3" aria-hidden />
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        {checked(tx, day, row.advisories_checked_at)}
        {row.advisory_error
          ? ` ${tx("The last check failed; showing the previous result.")}`
          : ""}{" "}
        <a
          href={osvPackageLink(row.package_ecosystem, row.package_name)}
          target="_blank"
          rel="noopener noreferrer"
          className={link}
        >
          {tx("Search OSV.dev")} <ExternalLink className="size-3" aria-hidden />
        </a>
      </p>
    </div>
  );
}

function Licence({ row, day }: { row: LifecycleRow | null; day: Day }) {
  const { tx } = useI18n();
  if (!row?.package_name) return null;
  const cls = licenceClass(row.licence);
  return (
    <div>
      <h4 className="text-sm font-medium">{tx("Package licence")}</h4>
      {row.licence_previous && row.licence_changed_at && (
        <p
          role="status"
          className="mt-1 flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-sm"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {tx("Licence changed from {old} to {now} on {date}. Flagged for the committee.", {
            old: row.licence_previous,
            now: row.licence ?? "",
            date: day(row.licence_changed_at),
          })}
        </p>
      )}
      <p className="mt-1 text-sm">
        {row.licence ? (
          <>
            <span className="font-medium">{row.licence}</span> · {tx(LICENCE_CLASS_LABEL[cls])}
            {row.licence_version ? ` · ${tx("version {v}", { v: row.licence_version })}` : ""}
          </>
        ) : (
          <span className="text-muted-foreground">{tx("No licence recorded yet.")}</span>
        )}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {checked(tx, day, row.licence_checked_at)} {tx("Source: deps.dev, latest stable version.")}
      </p>
    </div>
  );
}

function SourcesForm({ itemId, row }: { itemId: string; row: LifecycleRow | null }) {
  const { tx } = useI18n();
  const qc = useQueryClient();
  const save = useServerFn(saveLifecycleSources);
  const initial = {
    eolProduct: row?.eol_product ?? "",
    eolCycle: row?.eol_cycle ?? "",
    ecosystem: row?.package_ecosystem ?? "",
    packageName: row?.package_name ?? "",
    releaseNotesUrl: row?.release_notes_url ?? "",
  };
  const [v, setV] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const field = (k: keyof typeof v, label: string, hint: string, placeholder = "") => (
    <label className="block text-sm">
      <span className="font-medium">{tx(label)}</span>
      <span className="block text-xs text-muted-foreground">{tx(hint)}</span>
      <Input
        className="mt-1 min-h-11"
        value={v[k]}
        placeholder={placeholder}
        onChange={(e) => setV({ ...v, [k]: e.target.value })}
      />
    </label>
  );
  return (
    <details className="rounded-lg border border-border p-3 print:hidden">
      <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">
        {tx("Lookup settings")}
      </summary>
      <form
        className="mt-3 grid gap-3 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const r = await save({
              data: {
                itemId,
                ...v,
                ecosystem: (v.ecosystem || null) as (typeof ECOSYSTEMS)[number] | null,
              },
            });
            if (!r.ok) setError(r.error);
            else {
              toast.success(tx("Saved. The next scheduled check uses these settings."));
              await qc.invalidateQueries({ queryKey: ["lifecycle", itemId] });
            }
          } catch {
            setError(tx("Could not save. Try again."));
          } finally {
            setBusy(false);
          }
        }}
      >
        {field(
          "eolProduct",
          "endoflife.date product",
          "Leave empty to match by name.",
          row?.eol_matched ?? "nodejs",
        )}
        {field("eolCycle", "Version in use", "As endoflife.date names it, for example 22.", "22")}
        <label className="block text-sm">
          <span className="font-medium">{tx("Package ecosystem")}</span>
          <span className="block text-xs text-muted-foreground">
            {tx("For advisories and the licence.")}
          </span>
          <select
            className="mt-1 min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={v.ecosystem}
            onChange={(e) => setV({ ...v, ecosystem: e.target.value })}
          >
            <option value="">{tx("None")}</option>
            {ECOSYSTEMS.map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </select>
        </label>
        {field("packageName", "Package name", "Exactly as published, for example react.")}
        <div className="sm:col-span-2">
          {field(
            "releaseNotesUrl",
            "Release notes link",
            "Public https page used by the AI release-notes summary.",
            "https://",
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive sm:col-span-2">
            {error}
          </p>
        )}
        <div className="sm:col-span-2">
          <Button type="submit" size="sm" disabled={busy} className="min-h-11">
            {busy ? tx("Saving…") : tx("Save lookup settings")}
          </Button>
        </div>
      </form>
    </details>
  );
}

function ReleaseNotesCard({ itemId, name }: { itemId: string; name: string }) {
  const { tx } = useI18n();
  const run = useServerFn(aiReleaseNotes);
  const tool = useAiTool<{ itemId: string }, ReleaseNotesResult>(run as never);
  const v = tool.value;
  const group = (title: string, items: string[]) =>
    items.length > 0 && (
      <div>
        <p className="font-medium">{tx(title)}</p>
        <BulletList items={items} />
      </div>
    );
  return (
    <div className="print:hidden">
      <AiCard
        title={tx("Summarise release notes")}
        description={tx("What in {name}'s latest release notes matters to us.", { name })}
        action={tx("Summarise")}
        busy={tool.busy}
        error={tool.error}
        onRun={() => void tool.run({ itemId })}
      >
        {v && (
          <>
            <p>{v.summary}</p>
            {v.covers && (
              <p className="text-xs text-muted-foreground">{tx("Covers: {c}", { c: v.covers })}</p>
            )}
            {group("Breaking changes", v.breaking)}
            {group("Licence", v.licence)}
            {group("Security fixes", v.security)}
            {group("Other actions", v.actions)}
            <p className="text-xs">
              <a href={v.source} target="_blank" rel="noopener noreferrer" className={link}>
                {v.sourceTitle || tx("Release notes")}{" "}
                <ExternalLink className="size-3" aria-hidden />
              </a>
            </p>
          </>
        )}
      </AiCard>
    </div>
  );
}
