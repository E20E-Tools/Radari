import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { dbErrorText } from "./db-error-text";
import { useRouterState } from "@tanstack/react-router";
import { publishedHomeLayout, type HomeLayout } from "./home-layout";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import type { Category, RadarItem, RadarSettings } from "./radar-types";
import { toast } from "sonner";
import { useUiText } from "./i18n";
import { flushTeamWebhooksNow } from "./team-webhooks.functions";
import { debounce } from "./team-webhooks";
import { readsFullData } from "./public-read";
import {
  keepStoredStatus,
  toStatusDateMap,
  withEffectiveStatus,
  type StatusDateMap,
} from "./item-status";
import { createScopedRead, readParallel } from "./scoped-read";
import { createInflight, runSave, type SaveFailure } from "./mutation";
import { newIdempotencyKey, type ReplaceOperation } from "./radar-replace";
import {
  applyItemEvent,
  BulkDetector,
  toItemEvent,
  withItemDefaults,
  type ItemMeta,
} from "./realtime-apply";

import {
  StoreContext,
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  type ReplaceResult,
  type StoreValue,
} from "./radar-store";

/** Ring/quadrant moves and deletions require a meaningful reason (3+ characters). */
function askReason(given: string | undefined, del = false): string | null {
  const g = (given ?? "").trim();
  if (g.length >= 3) return g.slice(0, 300);
  if (typeof window === "undefined") return null;
  const r = window.prompt(
    del
      ? "Reason for deleting this technology (required)"
      : "Reason for this ring or section move (required)",
  );
  if (r === null) return null;
  return r.trim().length >= 3 ? r.trim().slice(0, 300) : askReason(r, del);
}

const toJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as Json;
/** radar_config.value is NOT NULL; categories and settings are always an array or object. */
const toConfigJson = (v: unknown): NonNullable<Json> => {
  const json = toJson(v);
  if (json === null) throw new Error("Configuration value cannot be empty");
  return json;
};

function report(error: { message: string } | null) {
  if (error) {
    console.error(error);
    toast.error(dbErrorText(error.message), { duration: 8000 });
  }
}
const showFailure = (f: SaveFailure) => report({ message: f.message });

export function RadarStoreProvider({ children }: { children: ReactNode }) {
  const { tx } = useUiText();
  const [items, setItems] = useState<RadarItem[]>([]);
  // Dates that expire the displayed "New" status; stored item data keeps its own status.
  const [statusDates, setStatusDates] = useState<StatusDateMap>(() => new Map());
  const datesRef = useRef<StatusDateMap>(statusDates);
  datesRef.current = statusDates;
  const shownItems = useMemo(() => withEffectiveStatus(items, statusDates), [items, statusDates]);
  const [categories, setCats] = useState<Category[]>(DEFAULT_CATEGORIES);
  const [settings, setSett] = useState<RadarSettings>(DEFAULT_SETTINGS);
  const [homeLayout, setHomeLayout] = useState<HomeLayout | null>(null);
  const [loaded, setLoaded] = useState(false);
  const revs = useRef(new Map<string, number>());
  const itemMeta = useRef(new Map<string, ItemMeta>());
  const cfgStamp = useRef(new Map<string, string>());
  const pendingCfg = useRef(new Set<string>());
  const itemsRef = useRef<RadarItem[]>([]);
  const inflight = useRef(createInflight());
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());
  // Bumps on sign-in/out so the realtime channel switches tables per audience.
  const [sessionTick, setSessionTick] = useState(0);
  const reads = useRef(createScopedRead());
  const cfgQueue = useRef(new Map<string, Promise<unknown>>());
  const cfgOps = useRef(new Map<string, number[]>());
  const cfgConfirmed = useRef(new Map<string, unknown>());
  const cfgSeq = useRef(0);
  const identity = useRef<string | undefined>(undefined);
  // Bumps whenever the account or data audience changes. Every read, mutation and queued
  // config save captures it and applies its result only while it is still current.
  const generation = useRef(0);
  // Reactive audience: internal navigation into /embed must switch to public data at once.
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const embedAudience = !readsFullData(pathname, true);

  const selectScope = useCallback((userId: string | undefined) => {
    const full = readsFullData(pathRef.current, !!userId);
    const key = `${userId ?? "guest"}:${full ? "full" : "public"}`;
    if (reads.current.select(key)) {
      generation.current += 1;
      identity.current = userId;
      itemsRef.current = [];
      // Undispatched config saves belong to the previous account/audience: drop them.
      cfgQueue.current.clear();
      cfgOps.current.clear();
      cfgConfirmed.current.clear();
      pendingCfg.current.clear();
      setSaving(new Set());
      setItems([]);
      revs.current.clear();
      itemMeta.current.clear();
      cfgStamp.current.clear();
      setCats(DEFAULT_CATEGORIES);
      setSett(DEFAULT_SETTINGS);
      setHomeLayout(null);
      setLoaded(false);
    }
    return full;
  }, []);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  /** Config-only refresh: radar_config events must not reload every item. */
  const fetchConfig = useCallback(async (full: boolean) => {
    const current = reads.current.current();
    let { data: cfg } = full
      ? await supabase.from("radar_config").select("key,value,updated_at")
      : await supabase.rpc("radar_config_public");
    // Accounts without a role cannot read full settings; fall back to the public allowlist.
    if (!cfg?.length) cfg = (await supabase.rpc("radar_config_public")).data;
    if (!current()) return;
    // A refresh must not advance the CAS baseline of a key with saves still queued/running:
    // those saves keep the version their draft was based on and surface conflicts explicitly.
    cfg?.forEach((r) => {
      if (!pendingCfg.current.has(r.key)) {
        cfgStamp.current.set(r.key, r.updated_at);
        cfgConfirmed.current.set(r.key, r.value);
      }
    });
    // A realtime refresh must not overwrite a config save that is still in flight.
    const c = cfg?.find((r) => r.key === "categories")?.value;
    if (
      Array.isArray(c) &&
      c.length &&
      c.every((x) => x && typeof x === "object" && "id" in x) &&
      !pendingCfg.current.has("categories")
    )
      setCats(c as unknown as Category[]);
    const s = cfg?.find((r) => r.key === "settings")?.value;
    // Editors/viewers cannot read the private homeLayout row; fetch its public projection separately.
    const publicHome = full
      ? (await supabase.rpc("radar_config_public")).data?.find((r) => r.key === "homeLayout")?.value
      : cfg?.find((r) => r.key === "homeLayout")?.value;
    if (current()) setHomeLayout(publishedHomeLayout(publicHome));
    if (s && typeof s === "object" && !pendingCfg.current.has("settings"))
      setSett({ ...DEFAULT_SETTINGS, ...(s as object) });
  }, []);

  const fetchAll = useCallback(async () => {
    // Visitors read the sanitized public projection; signed-in role holders read full details.
    const { data: sess } = await supabase.auth.getSession();
    // The embed always shows published public data, even for signed-in viewers.
    const full = selectScope(sess.session?.user.id);
    return reads.current.run(async (current) => {
      void supabase.rpc("radar_item_status_dates").then(({ data }) => {
        if (current() && data) setStatusDates(toStatusDateMap(data));
      });
      const [{ data: rows, error: rowsError }] = await readParallel(
        () =>
          full
            ? supabase
                .from("radar_items")
                .select("id,data,sort,revision,updated_at")
                .order("sort")
                .order("updated_at")
            : supabase
                .from("radar_items_public")
                .select("id,data,sort,updated_at")
                .order("sort")
                .order("updated_at"),
        () => fetchConfig(full),
      );
      if (!current()) return;
      if (rowsError)
        toast.error(
          "Could not load the latest radar data. Showing what was loaded before; refresh to try again.",
        );
      if (rows) {
        revs.current = new Map(
          rows.map((r) => [r.id, "revision" in r ? (r.revision as number) : 0]),
        );
        itemMeta.current = new Map(
          rows.map((r) => [
            r.id,
            { sort: r.sort as number, updatedAt: (r.updated_at as string) ?? "" },
          ]),
        );
        // Skip any row whose stored data is not an item object instead of crashing the radar.
        setItems(
          rows
            .filter((r) => r.data && typeof r.data === "object" && !Array.isArray(r.data))
            .map((r) => withItemDefaults(r.data as unknown as RadarItem)),
        );
      }
      setLoaded(true);
    });
  }, [fetchConfig, selectScope]);

  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;
    // Bulk imports fire many row events; refetch once 500 ms after the last one.
    const refetch = debounce(() => void fetchAll(), 500);
    const detector = new BulkDetector();

    const setup = async () => {
      const { data: sess } = await supabase.auth.getSession();
      if (cancelled) return;
      const full = readsFullData(pathRef.current, !!sess.session);
      await fetchAll();
      if (cancelled) return;
      const gen = generation.current;
      // Visitors without a session subscribe only to the public projection;
      // role holders only to the full table. One channel per audience.
      const table = full ? "radar_items" : "radar_items_public";
      channel = supabase
        .channel(`radar-sync-${full ? "full" : "public"}-${Math.random().toString(36).slice(2)}`)
        .on("postgres_changes", { event: "*", schema: "public", table }, (payload) => {
          // Late events from a cancelled subscription or a previous audience are ignored.
          if (cancelled || generation.current !== gen) return;
          // Apply single-row payloads directly; fall back to a debounced full
          // refetch when the payload is incomplete or a bulk operation bursts.
          if (detector.record()) return refetch();
          const ev = toItemEvent(payload);
          if (!ev) return refetch();
          const next = applyItemEvent(itemsRef.current, itemMeta.current, revs.current, ev);
          if (next) {
            // Compose consecutive events before React commits: the next event reads this result.
            itemsRef.current = next;
            setItems(next);
          } else refetch();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "radar_config" }, () => {
          if (cancelled || generation.current !== gen) return;
          void fetchConfig(full);
        })
        .subscribe();
    };
    void setup();

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT") return;
      // INITIAL_SESSION is handled by setup; same-account sign-in needs no second fetch.
      if (identity.current === session?.user.id) return;
      selectScope(session?.user.id);
      setSessionTick((t) => t + 1);
    });
    return () => {
      cancelled = true;
      refetch.cancel();
      authSub.subscription.unsubscribe();
      if (channel) supabase.removeChannel(channel);
    };
  }, [fetchAll, fetchConfig, selectScope, sessionTick, embedAudience]);

  /**
   * Per-key config saves. State per key: the last confirmed server value/version
   * (`cfgConfirmed`/`cfgStamp`) and the ordered operations still queued or running
   * (`cfgOps`). The displayed value is the newest pending value, else the confirmed one.
   * A failed operation never rolls back over a newer queued edit; the key stays pending
   * until every operation settles. CAS conflicts are reported, never retried with a newer token.
   */
  const saveConfig = <T,>(
    key: "categories" | "settings",
    value: T,
    apply: (v: T) => void,
  ): Promise<boolean> => {
    const gen = generation.current;
    const opId = ++cfgSeq.current;
    apply(value);
    pendingCfg.current.add(key);
    const ops = cfgOps.current.get(key) ?? [];
    ops.push(opId);
    cfgOps.current.set(key, ops);
    const settle = (ok: boolean) => {
      if (generation.current !== gen) return ok;
      const list = (cfgOps.current.get(key) ?? []).filter((id) => id !== opId);
      cfgOps.current.set(key, list);
      if (!list.length) {
        pendingCfg.current.delete(key);
        // Nothing newer is queued: reconcile the view with the last confirmed server value.
        if (!ok && cfgConfirmed.current.has(key)) apply(cfgConfirmed.current.get(key) as T);
      }
      return ok;
    };
    const run = (cfgQueue.current.get(key) ?? Promise.resolve()).then(async () => {
      // Never dispatch an edit queued under another account/audience with the current session.
      if (generation.current !== gen) return false;
      return settle(await saveConfigNow(key, value, gen));
    });
    cfgQueue.current.set(
      key,
      run.catch(() => settle(false)),
    );
    return run;
  };
  const saveConfigNow = async <T,>(
    key: "categories" | "settings",
    value: T,
    gen: number,
  ): Promise<boolean> => {
    const stamp = cfgStamp.current.get(key);
    const now = new Date().toISOString();
    const r = await runSave(
      async () => {
        if (!stamp)
          return supabase
            .from("radar_config")
            .insert({ key, value: toConfigJson(value), updated_at: now })
            .select("updated_at");
        return supabase
          .from("radar_config")
          .update({ value: toConfigJson(value), updated_at: now })
          .eq("key", key)
          .eq("updated_at", stamp)
          .select("updated_at");
      },
      { idempotent: false },
    );
    if (generation.current !== gen) return false; // stale completion: not this account's result
    if (r.ok && r.value && r.value.length) {
      cfgStamp.current.set(key, r.value[0]!.updated_at);
      cfgConfirmed.current.set(key, toJson(value));
      return true;
    }
    if (r.ok) {
      toast.error(
        tx(
          "Someone else saved these settings first. Their version is loaded â€” review it and save again.",
        ),
        { duration: 10000 },
      );
      // Load the other actor's version as the new confirmed baseline (queued edits still
      // carry the old token and will conflict explicitly rather than overwrite it).
      const { data } = await supabase
        .from("radar_config")
        .select("value,updated_at")
        .eq("key", key)
        .maybeSingle();
      if (data && generation.current === gen) {
        cfgConfirmed.current.set(key, data.value);
      }
    } else showFailure(r.failure);
    return false;
  };

  // Nothing changes locally until the database commits; on failure the radar reloads unchanged.
  const runReplace = async (
    op: ReplaceOperation,
    shownNext: RadarItem[],
    cats: Category[] | null,
    sett: RadarSettings | null,
  ) => {
    const next = shownNext.map(restoreStatus);
    const key = newIdempotencyKey(); // same key on every retry, so a retry can never apply twice
    const r = await runSave(
      () =>
        supabase.rpc("radar_replace_all", {
          _operation: op,
          _items: toJson(next),
          _categories: cats ? toJson(cats) : null,
          _settings: sett ? toJson(sett) : null,
          _idempotency_key: key,
        }),
      { idempotent: true, timeoutMs: 30000 },
    );
    await fetchAll();
    if (!r.ok) {
      showFailure(r.failure);
      return null;
    }
    toast.success(`Saved: ${(r.value as unknown as ReplaceResult).items} technologies`);
    return r.value as unknown as ReplaceResult;
  };

  /** Untouched displayed statuses are written back as stored, never as the expired view. */
  const restoreStatus = (item: RadarItem) => {
    const stored = itemsRef.current.find((i) => i.id === item.id);
    const shown = stored ? withEffectiveStatus([stored], datesRef.current)[0] : undefined;
    return keepStoredStatus(item, stored, shown);
  };

  const value: StoreValue = {
    items: shownItems,
    storedItems: items,
    categories,
    settings,
    loaded,
    refresh: fetchAll,
    upsert: (input, opts) => {
      const item = restoreStatus(input);
      return inflight.current.run(
        item.id,
        async () => {
          const gen = generation.current;
          setSaving((p) => new Set(p).add(item.id));
          try {
            const prev = opts?.create ? undefined : itemsRef.current.find((i) => i.id === item.id);
            const moved = !!prev && (prev.ring !== item.ring || prev.quadrant !== item.quadrant);
            const reason = moved ? askReason(opts?.reason) : (opts?.reason ?? "");
            if (reason === null) return false;
            // An edit session sends the revision it started from, never the latest one.
            const expected =
              opts?.baseRevision !== undefined
                ? opts.baseRevision
                : prev
                  ? revs.current.get(item.id)
                  : null;
            if (generation.current !== gen) return false;
            const r = await runSave(
              () =>
                supabase.rpc("radar_mutate_item", {
                  _op: prev ? "update" : "create",
                  _item: toJson(item),
                  _expected_revision: expected as number,
                  _reason: reason,
                  _source: opts?.source ?? "manage",
                }),
              { idempotent: false },
            );
            // A completion after an account/audience switch is not a result for the new view.
            if (generation.current !== gen) return false;
            if (r.ok && prev && prev.ring !== item.ring)
              void flushTeamWebhooksNow().catch(() => undefined);
            if (!r.ok) {
              if (r.failure.kind === "conflict") {
                await fetchAll();
                const theirs = itemsRef.current.find((i) => i.id === item.id);
                toast.error(
                  `"${item.name}" was changed by someone else (now in ${theirs?.ring ?? "?"}). Your edit was not saved.`,
                  {
                    duration: 15000,
                    action: {
                      label: "Overwrite with mine",
                      onClick: () => {
                        // Explicit user choice: rebase onto the version that is now loaded.
                        void value.upsert(item, {
                          ...opts,
                          reason,
                          baseRevision: revs.current.get(item.id) ?? null,
                          create: false,
                        });
                      },
                    },
                  },
                );
              } else {
                showFailure(r.failure);
                if (r.failure.kind !== "offline") await fetchAll();
              }
              return false;
            }
            const res = r.value as unknown as { revision: number; item: RadarItem };
            revs.current.set(item.id, res.revision);
            setItems((list) =>
              list.some((i) => i.id === item.id)
                ? list.map((i) => (i.id === item.id ? res.item : i))
                : [...list, res.item],
            );
            toast.success(`Saved "${res.item.name}"`);
            return true;
          } finally {
            setSaving((p) => {
              const n = new Set(p);
              n.delete(item.id);
              return n;
            });
          }
        },
        false,
      );
    },
    remove: (id, given) =>
      inflight.current.run(
        id,
        async () => {
          const gen = generation.current;
          const reason = askReason(given, true);
          if (reason === null) return false;
          const r = await runSave(
            () =>
              supabase.rpc("radar_mutate_item", {
                _op: "delete",
                _item: toJson({ id }),
                _expected_revision: revs.current.get(id) as number,
                _reason: reason,
                _source: "manage",
              }),
            { idempotent: false },
          );
          if (generation.current !== gen) return false;
          if (!r.ok) {
            showFailure(r.failure);
            await fetchAll();
            return false;
          }
          setItems((list) => list.filter((i) => i.id !== id));
          toast.success("Deleted");
          return true;
        },
        false,
      ),
    replaceAll: (next, opts) =>
      runReplace(
        opts?.operation ?? "replace_all",
        next,
        opts?.categories ?? null,
        opts?.settings ?? null,
      ),
    restoreSnapshot: async (id) => {
      const key = newIdempotencyKey();
      const r = await runSave(
        () => supabase.rpc("radar_restore_snapshot", { _snapshot_id: id, _idempotency_key: key }),
        { idempotent: true, timeoutMs: 30000 },
      );
      await fetchAll();
      if (!r.ok) {
        showFailure(r.failure);
        return null;
      }
      return r.value as unknown as ReplaceResult;
    },
    setCategories: (c) => saveConfig("categories", c, setCats),
    setSettings: (s) =>
      saveConfig("settings", s, (v: RadarSettings) => setSett({ ...DEFAULT_SETTINGS, ...v })),
    homeLayout,
    revisionOf: (id) => revs.current.get(id),
    saving,
  };

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
