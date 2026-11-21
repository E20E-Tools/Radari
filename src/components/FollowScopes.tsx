import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { RINGS, type RingId } from "@/lib/radar-types";
import { Button } from "@/components/ui/button";

type Scopes = { quadrants: string[]; rings: RingId[] };
const table = () => supabase.from("user_follow_scopes" as never);

/** Follow whole sections or rings: any change to a technology in them notifies you (in-app). */
export function FollowScopes() {
  const { user } = useAuth();
  const { t, tx } = useI18n();
  const { categories } = useRadarStore();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["follow-scopes", user?.id],
    enabled: !!user,
    queryFn: async (): Promise<Scopes> => {
      const { data, error } = await table().select("quadrants,rings").maybeSingle();
      if (error) throw error;
      const d = data as Scopes | null;
      return { quadrants: d?.quadrants ?? [], rings: d?.rings ?? [] };
    },
  });
  const [draft, setDraft] = useState<Scopes>({ quadrants: [], rings: [] });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setDraft(q.data);
  }, [q.data]);
  if (!user || !q.data) return null;
  const toggle = <K extends keyof Scopes>(k: K, v: Scopes[K][number]) =>
    setDraft((d) => {
      const list = d[k] as string[];
      return { ...d, [k]: list.includes(v) ? list.filter((x) => x !== v) : [...list, v] };
    });
  const dirty = JSON.stringify(draft) !== JSON.stringify(q.data);
  const save = async () => {
    setBusy(true);
    const { error } = await table().upsert({
      user_id: user.id,
      quadrants: draft.quadrants,
      rings: draft.rings,
      updated_at: new Date().toISOString(),
    } as never);
    setBusy(false);
    if (error) {
      toast.error(tx("Could not save what you follow."));
      return;
    }
    toast.success(tx("Saved"));
    await qc.invalidateQueries({ queryKey: ["follow-scopes", user.id] });
  };
  const chip = (on: boolean) =>
    `inline-flex min-h-9 items-center gap-2 rounded-full border px-3 text-sm ${on ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground"}`;
  return (
    <section
      className="space-y-3 rounded-lg border border-border bg-card p-4"
      data-testid="follow-scopes"
    >
      <div>
        <h2 className="font-semibold">{tx("Sections and rings you follow")}</h2>
        <p className="text-sm text-muted-foreground">
          {tx("Any change to a technology in them notifies you here, as if you followed it.")}
        </p>
      </div>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-muted-foreground">{tx("Sections")}</legend>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <label key={c.id} className={chip(draft.quadrants.includes(c.id))}>
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={draft.quadrants.includes(c.id)}
                onChange={() => toggle("quadrants", c.id)}
              />
              {c.name}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-muted-foreground">
          {tx("Rings (e.g. everything that enters Hold)")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {RINGS.map((r) => (
            <label key={r} className={chip(draft.rings.includes(r))}>
              <input
                type="checkbox"
                className="size-4 accent-[var(--primary)]"
                checked={draft.rings.includes(r)}
                onChange={() => toggle("rings", r)}
              />
              {t(`ring.${r}` as never)}
            </label>
          ))}
        </div>
      </fieldset>
      <Button size="sm" disabled={!dirty || busy} onClick={() => void save()}>
        {tx("Save")}
      </Button>
    </section>
  );
}
