import { useEffect, useState } from "react";
import { useDraftGuard } from "@/components/manage/unsaved-context";
import { useServerFn } from "@tanstack/react-start";
import { History, LockKeyhole, Search, Save, Undo2, Download } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useFeatures } from "@/lib/feature-provider";
import {
  FEATURES,
  FEATURE_GROUPS,
  AUDIENCES,
  featureState,
  stageFeature,
  changedFeatures,
  isFeatureAllowed,
  type FeatureFlags,
  type FeatureAudience,
  affectedBy,
} from "@/lib/features";
import { readFeatureAdministration, saveFeatureFlags } from "@/lib/features.functions";
import { featureImpact } from "@/lib/feature-impact";
import { safeCsvCell } from "@/lib/item-field-rules";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Switch } from "./ui/switch";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "./ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "./ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "./ui/sheet";
import { Accordion, AccordionItem, AccordionTrigger, AccordionContent } from "./ui/accordion";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./ui/tooltip";
import { SettingsCard, SettingsToolbar } from "@/components/manage/settings-ui";

interface FlagEvent {
  id: number;
  key: string;
  old_enabled: boolean;
  new_enabled: boolean;
  old_audience: string;
  new_audience: string;
  reason: string;
  actor: string;
  created_at: string;
}
export function FeatureSwitches() {
  const { isAdmin } = useAuth();
  const { tx, tl } = useI18n();
  const ctx = useFeatures();
  const read = useServerFn(readFeatureAdministration);
  const save = useServerFn(saveFeatureFlags);
  const [staged, setStaged] = useState<FeatureFlags>(ctx.flags);
  const [saved, setSaved] = useState<FeatureFlags>(ctx.flags);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [review, setReview] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState(false);
  const [events, setEvents] = useState<FlagEvent[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [openRequests, setOpenRequests] = useState<number>(0);
  const [installedKeys, setInstalledKeys] = useState<Set<string> | null>(null);
  const [historyFilter, setHistoryFilter] = useState("all");
  const [parentPrompt, setParentPrompt] = useState<{ key: string; parents: string[] } | null>(null);
  const [metadata, setMetadata] = useState<
    Record<string, { updated_at: string; updated_by: string }>
  >({});
  useEffect(() => {
    if (!isAdmin) return;
    void read()
      .then((data) => {
        setEvents(data.events as FlagEvent[]);
        setNames(data.names);
        setOpenRequests(data.openRequests);
        setInstalledKeys(new Set(data.registry.map((row) => row.key)));
        const rows = Array.isArray(data.flags) ? data.flags : [];
        setMetadata(
          Object.fromEntries(
            rows.map((row) => {
              const r = row as unknown as { key: string; updated_at: string; updated_by: string };
              return [r.key, r];
            }),
          ),
        );
      })
      .catch(() => toast.error(tx("Could not load history")));
  }, [isAdmin, read, tx]);
  useEffect(() => {
    if (changedFeatures(saved, staged).length === 0) {
      setSaved(ctx.flags);
      setStaged(ctx.flags);
    }
  }, [ctx.flags]); // eslint-disable-line react-hooks/exhaustive-deps
  const changes = changedFeatures(saved, staged);
  useDraftGuard("features", changes.length > 0 && !busy, () => setStaged(saved));
  const impacts = featureImpact(saved, staged);
  const onCount = FEATURES.filter((f) => isFeatureAllowed(f.key, staged, "admin")).length;
  const blockedCount = FEATURES.filter(
    (f) => featureState(f.key, staged).enabled && !isFeatureAllowed(f.key, staged, "admin"),
  ).length;
  const limited = FEATURES.filter(
    (f) =>
      featureState(f.key, staged).enabled && featureState(f.key, staged).audience !== "everyone",
  ).length;
  const audienceName = (a: string) =>
    ({
      everyone: "Everyone",
      signed_in: "Signed-in users",
      staff: "Editors & admins",
      admins: "Admins only",
    })[a] ?? a;
  const name = (key: string) => {
    const f = FEATURES.find((x) => x.key === key);
    return f ? tl(f.nameEn) : key;
  };
  const toggle = (key: string, on: boolean) => {
    const f = FEATURES.find((x) => x.key === key);
    if (!f || f.core || !installedKeys?.has(key)) return;
    const missing = (f.dependsOn ?? []).filter((k) => !featureState(k, staged).enabled);
    if (on && missing.length) {
      setParentPrompt({ key, parents: missing });
      return;
    }
    setStaged((state) => stageFeature(state, key, { enabled: on }));
  };
  const fmt = (iso: string) =>
    new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Riyadh" });
  async function commit() {
    if (reason.trim().length < 5 || !changes.length) return;
    setBusy(true);
    try {
      await save({ data: { changes, reason } });
      const flags = { ...saved, ...Object.fromEntries(changes.map((c) => [c.key, c])) };
      ctx.replace(flags);
      setSaved(flags);
      setStaged(flags);
      setReview(false);
      setReason("");
      toast.success(tx("Services updated"));
      try {
        const fresh = await read();
        setEvents(fresh.events as FlagEvent[]);
        setNames(fresh.names);
      } catch {
        toast.error(tx("Saved; history could not refresh"));
      }
    } catch {
      toast.error(tx("Could not save — no changes applied"));
    } finally {
      setBusy(false);
    }
  }
  function exportHistory() {
    const q = (v: unknown) => safeCsvCell(v);
    const rows = events.filter((e) => historyFilter === "all" || e.key === historyFilter);
    const csv = [
      "feature,old_enabled,new_enabled,old_audience,new_audience,reason,actor,created_at",
      ...rows.map((e) =>
        [
          e.key,
          e.old_enabled,
          e.new_enabled,
          e.old_audience,
          e.new_audience,
          e.reason,
          e.actor,
          e.created_at,
        ]
          .map(q)
          .join(","),
      ),
    ].join("\n");
    const url = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "feature-history.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
  if (!isAdmin) return null;
  return (
    <div dir={"ltr"}>
      <SettingsCard
        id="features"
        layout="stack"
        title={tx("Features")}
        description={
          <>
            {tx("Turn each service on or off. Data is kept when a service is off.")}{" "}
            <span className="text-foreground">
              {tx("{onCount} on · {v} off · {limited} limited audience ·", {
                onCount,
                v: FEATURES.length - onCount,
                limited,
              })}{" "}
              {tx("{blockedCount} blocked by prerequisites", { blockedCount })}
            </span>
          </>
        }
        actions={
          <Button variant="outline" onClick={() => setHistory(true)}>
            <History />
            {tx("History")}
          </Button>
        }
      >
        <SettingsToolbar label={tx("Service filters")}>
          <div className="relative min-w-0 flex-1">
            <Search className="absolute start-3 top-3 size-4 text-muted-foreground" />
            <Input
              className="ps-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={tx("Search services")}
              placeholder={tx("Search services")}
            />
          </div>
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger className="w-44 pointer-coarse:h-11" aria-label={tx("Filter services")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[
                ["all", "All"],
                ["on", "On"],
                ["off", "Off"],
                ["limited", "Limited audience"],
                ["blocked", "Blocked by prerequisites"],
              ].map(([v, label]) => (
                <SelectItem key={v} value={v ?? "all"}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsToolbar>
        <TooltipProvider>
          <Accordion
            type="multiple"
            defaultValue={FEATURE_GROUPS.map((g) => g[0])}
            className="divide-y divide-border border-y border-border"
          >
            {FEATURE_GROUPS.map(([group, en]) => {
              const all = FEATURES.filter((f) => f.group === group);
              const rows = all.filter((f) => {
                const s = featureState(f.key, staged);
                return (
                  [f.nameEn, f.descEn, tl(f.nameEn), tl(f.descEn), f.key].some((v) =>
                    v.toLowerCase().includes(search.toLowerCase()),
                  ) &&
                  (filter === "all" ||
                    (filter === "on" && s.enabled) ||
                    (filter === "off" && !s.enabled) ||
                    (filter === "limited" && s.audience !== "everyone") ||
                    (filter === "blocked" &&
                      s.enabled &&
                      !isFeatureAllowed(f.key, staged, "admin")))
                );
              });
              if (!rows.length) return null;
              const editable = all.filter((f) => !f.core && installedKeys?.has(f.key));
              return (
                <AccordionItem key={group} value={group} className="border-0">
                  <div className="flex items-center gap-3">
                    <AccordionTrigger className="flex-1 text-start">
                      {en} · {all.filter((f) => featureState(f.key, staged).enabled).length}/
                      {all.length}
                    </AccordionTrigger>
                    <Switch
                      aria-label={`${tl("Toggle group")} ${en}`}
                      checked={editable.every((f) => featureState(f.key, staged).enabled)}
                      disabled={!editable.length}
                      onCheckedChange={(on) =>
                        setStaged((state) =>
                          editable.reduce(
                            (next, f) => stageFeature(next, f.key, { enabled: on }),
                            state,
                          ),
                        )
                      }
                    />
                  </div>
                  <AccordionContent>
                    <ul className="divide-y divide-border">
                      {rows.map((f) => {
                        const state = featureState(f.key, staged);
                        const missing = (f.dependsOn ?? []).filter(
                          (k) => !isFeatureAllowed(k, staged, "admin"),
                        );
                        const dependents = affectedBy(f.key, staged).map((k) => ({ key: k }));
                        if (
                          f.dependsOnAny?.length &&
                          !f.dependsOnAny.some((k) => isFeatureAllowed(k, staged, "admin"))
                        )
                          missing.push(...f.dependsOnAny);
                        const meta = metadata[f.key];
                        return (
                          <li
                            key={f.key}
                            id={`feature-${f.key}`}
                            className={`grid scroll-mt-24 gap-3 py-4 sm:grid-cols-[1fr_auto_12rem] sm:items-start ${missing.length ? "-mx-2 rounded-md bg-muted/40 px-2" : ""}`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 font-medium">
                                {name(f.key)}
                                <span className="text-xs font-normal text-muted-foreground">
                                  {f.core
                                    ? tx("Always on")
                                    : !state.enabled
                                      ? tx("Off")
                                      : isFeatureAllowed(f.key, staged, "admin")
                                        ? tx("On")
                                        : tx("Blocked")}
                                </span>
                                {f.core && (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span
                                        tabIndex={0}
                                        role="img"
                                        aria-label={tx("Core service — always on")}
                                        className="inline-flex size-6 items-center justify-center rounded"
                                      >
                                        <LockKeyhole
                                          className="size-4 text-muted-foreground"
                                          aria-hidden="true"
                                        />
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      {tx("Core service — always on")}
                                    </TooltipContent>
                                  </Tooltip>
                                )}
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">{tl(f.descEn)}</p>
                              {missing.length > 0 && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {tx("Off because {v}", { v: missing.map(name).join(", ") })}
                                </p>
                              )}
                              <div className="mt-2 flex flex-wrap gap-1 text-xs text-muted-foreground">
                                {[...(f.dependsOn ?? []), ...(f.dependsOnAny ?? [])].map((k) => (
                                  <span
                                    key={k}
                                    className="rounded border border-border px-2 py-0.5"
                                  >
                                    {tl("Needs:")} {name(k)}
                                    {f.dependsOnAny?.length ? tx(" (or)") : ""}
                                  </span>
                                ))}
                                {dependents.map((d) => (
                                  <span
                                    key={d.key}
                                    className="rounded border border-border px-2 py-0.5"
                                  >
                                    {tx("Also stops: {v}", { v: name(d.key) })}
                                  </span>
                                ))}
                              </div>
                              {!f.core && !installedKeys?.has(f.key) && (
                                <p className="mt-2 text-xs text-muted-foreground">
                                  {installedKeys
                                    ? tx("Pending activation — switch not installed")
                                    : tx("Checking switch availability…")}
                                </p>
                              )}
                              {meta && (
                                <p className="mt-2 text-xs text-muted-foreground">
                                  {fmt(meta.updated_at)} ·{" "}
                                  {names[meta.updated_by] ?? tx("Administrator")}
                                </p>
                              )}
                            </div>
                            <Switch
                              aria-label={name(f.key)}
                              disabled={f.core || !installedKeys?.has(f.key)}
                              checked={state.enabled}
                              onCheckedChange={(on) => toggle(f.key, on)}
                            />
                            <Select
                              value={state.audience}
                              onValueChange={(a) =>
                                setStaged((s) =>
                                  stageFeature(s, f.key, { audience: a as FeatureAudience }),
                                )
                              }
                              disabled={!state.enabled || f.core || !installedKeys?.has(f.key)}
                            >
                              <SelectTrigger
                                className="w-full pointer-coarse:h-11"
                                aria-label={`${name(f.key)} ${tl("audience")}`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {AUDIENCES.map((a) => (
                                  <SelectItem key={a} value={a}>
                                    {tl(audienceName(a))}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </li>
                        );
                      })}
                    </ul>
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        </TooltipProvider>
        {changes.length > 0 && (
          <div className="sticky bottom-3 z-30 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-background p-3 shadow-sm">
            <span role="status">{tx("{length} unsaved changes", { length: changes.length })}</span>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setStaged(saved)}>
                <Undo2 />
                {tx("Discard")}
              </Button>
              <Button onClick={() => setReview(true)}>
                <Save />
                {tx("Review & save")}
              </Button>
            </div>
          </div>
        )}
        <Dialog open={review} onOpenChange={setReview}>
          <DialogContent dir={"ltr"} className="max-h-[85vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{tx("Review service changes")}</DialogTitle>
              <DialogDescription>
                {
                  "Data is retained. Review all affected services and audiences below; unrelated services stay unchanged."
                }
              </DialogDescription>
            </DialogHeader>
            <ul className="space-y-3 text-sm">
              {changes.map((c) => {
                const prev = featureState(c.key, saved);
                return (
                  <li key={c.key} className="border-b border-border pb-2">
                    <p className="font-medium">
                      {name(c.key)}: {prev.enabled ? tx("On") : tx("Off")} →{" "}
                      {c.enabled ? tx("On") : tx("Off")} · {tl(audienceName(prev.audience))} →{" "}
                      {tl(audienceName(c.audience))}
                    </p>
                    {!c.enabled && c.key === "requests" && (
                      <p className="text-muted-foreground">
                        {`${openRequests} open requests are hidden, not deleted.`}
                      </p>
                    )}
                    {!c.enabled && c.key === "public_api" && (
                      <p className="text-muted-foreground">
                        {'Existing API keys receive 404 responses with error "feature_disabled".'}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="border-t border-border pt-3">
              <h3 className="font-medium">{tx("Availability impact")}</h3>
              <ul className="mt-2 space-y-2 text-sm">
                {impacts.map((impact) => (
                  <li key={impact.key}>
                    <span className="font-medium">{name(impact.key)}</span>
                    {impact.lost.length > 0 && (
                      <p className="text-muted-foreground">
                        {tx("Stops for: {v}", { v: impact.lost.join(", ") })}
                      </p>
                    )}
                    {impact.gained.length > 0 && (
                      <p className="text-muted-foreground">
                        {tx("Restores for: {v}", { v: impact.gained.join(", ") })}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              {impacts.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {tx("No immediate availability change.")}
                </p>
              )}
            </div>
            <label className="space-y-2 text-sm">
              {tx("Reason (at least 5 characters)")}
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} />
            </label>
            <Button disabled={busy || reason.trim().length < 5} onClick={() => void commit()}>
              {busy ? tx("Saving…") : tx("Save changes")}
            </Button>
          </DialogContent>
        </Dialog>
        <Dialog
          open={!!parentPrompt}
          onOpenChange={(open) => {
            if (!open) setParentPrompt(null);
          }}
        >
          <DialogContent dir={"ltr"}>
            <DialogHeader>
              <DialogTitle>{tx("Enable required services?")}</DialogTitle>
              <DialogDescription>{parentPrompt?.parents.map(name).join(", ")}</DialogDescription>
            </DialogHeader>
            <Button
              onClick={() => {
                if (!parentPrompt) return;
                const prompt = parentPrompt;
                setStaged((state) =>
                  [...prompt.parents, prompt.key].reduce(
                    (s, key) => stageFeature(s, key, { enabled: true }),
                    state,
                  ),
                );
                setParentPrompt(null);
              }}
            >
              {tx("Enable together")}
            </Button>
          </DialogContent>
        </Dialog>
        <Sheet open={history} onOpenChange={setHistory}>
          <SheetContent side={"right"} className="overflow-y-auto sm:max-w-xl" dir={"ltr"}>
            <SheetHeader>
              <SheetTitle>{tx("Service history")}</SheetTitle>
              <SheetDescription>{tx("Latest 100 changes")}</SheetDescription>
            </SheetHeader>
            <div className="mt-5 flex flex-wrap gap-2">
              <Select value={historyFilter} onValueChange={setHistoryFilter}>
                <SelectTrigger aria-label={tx("Filter history")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tx("All")}</SelectItem>
                  {FEATURES.map((f) => (
                    <SelectItem key={f.key} value={f.key}>
                      {name(f.key)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" onClick={exportHistory}>
                <Download />
                CSV
              </Button>
            </div>
            <ul className="mt-4 divide-y divide-border">
              {events
                .filter((e) => historyFilter === "all" || e.key === historyFilter)
                .map((e) => (
                  <li key={e.id} className="space-y-1 py-3 text-sm">
                    <p className="font-medium">
                      {name(e.key)} · {e.old_enabled ? tx("On") : tx("Off")} →{" "}
                      {e.new_enabled ? tx("On") : tx("Off")}
                    </p>
                    <p>
                      {tl(audienceName(e.old_audience))} → {tl(audienceName(e.new_audience))}
                    </p>
                    <p className="break-words text-muted-foreground">{e.reason}</p>
                    <p className="break-all text-xs text-muted-foreground">
                      {fmt(e.created_at)} · {names[e.actor] ?? tx("Administrator")}
                    </p>
                  </li>
                ))}
            </ul>
            {events.length === 0 && (
              <p className="mt-5 text-muted-foreground">{tx("No changes recorded yet")}</p>
            )}
          </SheetContent>
        </Sheet>
      </SettingsCard>
    </div>
  );
}
