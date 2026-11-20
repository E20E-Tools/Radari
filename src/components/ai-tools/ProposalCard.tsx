import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, ExternalLink, FilePlus2, PencilLine, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/gov/ui";
import type { ChangeProposal } from "@/lib/ai-tools";
import { useAuth } from "@/lib/auth";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import { RINGS, type RadarItem } from "@/lib/radar-types";
import { EMPTY_REQUEST, draftKey, serializeDraft, type RequestDraft } from "@/lib/requests";
import { useI18n } from "@/lib/i18n";

export type Proposal = ChangeProposal & { itemId: string | null; canEdit: boolean };

const FIELD_LABEL: Record<string, string> = {
  description: "Description",
  rationale: "Rationale",
  whenToUse: "When to use",
  whenNotToUse: "When not to use",
  recommendedAlternative: "Recommended alternative",
};
const TEXT_FIELDS = Object.keys(FIELD_LABEL) as (keyof typeof FIELD_LABEL)[];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60) || "technology";

/**
 * A change Archy prepared from a chat message. Nothing is saved until the person confirms:
 * editors apply it through the normal permission-checked save (the database still decides),
 * everyone else turns it into a pre-filled request.
 */
export function ProposalCard({ p }: { p: Proposal }) {
  const { t, tx, tl } = useI18n();
  const qLabel = useCategoryLabel();
  const { user, canEdit } = useAuth();
  const { items, upsert, remove } = useRadarStore();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const current = items.find((i) => i.id === p.itemId);
  const editor = canEdit && p.canEdit;
  const fields = TEXT_FIELDS.filter((f) => String(p[f as keyof ChangeProposal] ?? "").trim());
  const ringName = (r: string) => (r ? t(`ring.${r}` as never) : "—");
  const title =
    p.action === "add"
      ? tx("Add {name}", { name: p.name })
      : p.action === "move"
        ? tx("Move {name}", { name: current?.name ?? p.name })
        : p.action === "edit"
          ? tx("Update {name}", { name: current?.name ?? p.name })
          : tx("Remove {name}", { name: current?.name ?? p.name });
  const reason = "Proposed in Archy chat and confirmed by an editor";

  const apply = async () => {
    setBusy(true);
    try {
      let ok = false;
      if (p.action === "remove" && current) ok = await remove(current.id, reason);
      else if (p.action === "add") {
        if (!p.quadrant || !p.ring) {
          toast.error(tx("Choose a section and ring first — open the full editor."));
          return;
        }
        const taken = new Set(items.map((i) => i.id));
        let id = slug(p.name);
        for (let n = 2; taken.has(id); n++) id = `${slug(p.name)}-${n}`;
        const item: RadarItem = {
          id,
          name: p.name.trim(),
          quadrant: p.quadrant,
          ring: p.ring,
          status: "new",
          tags: [],
          description: p.description.trim(),
          rationale: p.rationale.trim(),
          history: [],
          ...(p.whenToUse.trim() ? { whenToUse: p.whenToUse.trim() } : {}),
          ...(p.whenNotToUse.trim() ? { whenNotToUse: p.whenNotToUse.trim() } : {}),
          ...(p.recommendedAlternative.trim()
            ? { recommendedAlternative: p.recommendedAlternative.trim() }
            : {}),
        };
        ok = await upsert(item, { reason, source: "modal", create: true });
      } else if (current && (p.action === "move" || p.action === "edit")) {
        const next: RadarItem = { ...current };
        if (p.action === "move" && p.ring) {
          next.ring = p.ring;
          next.status =
            RINGS.indexOf(p.ring) < RINGS.indexOf(current.ring) ? "moved-in" : "moved-out";
        }
        for (const f of fields) {
          const v = String(p[f as keyof ChangeProposal]).trim();
          (next as unknown as Record<string, string>)[f] = v;
        }
        ok = await upsert(next, { reason, source: "modal" });
      }
      if (ok) {
        setDone(true);
        toast.success(tx("Saved to the radar."));
      }
    } finally {
      setBusy(false);
    }
  };

  const asRequest = () => {
    if (!user) return;
    const draft: RequestDraft = {
      ...EMPTY_REQUEST,
      kind: p.action === "none" ? "" : p.action,
      itemId: current?.id ?? "",
      name: p.action === "add" ? p.name : "",
      quadrant: p.action === "add" ? p.quadrant : "",
      ring: p.action === "add" || p.action === "move" ? p.ring : "",
      description: p.description,
      reason: p.rationale,
      changes:
        p.action === "edit"
          ? Object.fromEntries(
              (["description", "rationale", "whenToUse"] as const)
                .filter((f) => p[f].trim())
                .map((f) => [f, p[f].trim()]),
            )
          : {},
    };
    try {
      localStorage.setItem(draftKey(user.id), serializeDraft(1, draft));
    } catch {
      toast.error(tx("Could not prepare the request in this browser."));
      return;
    }
    void navigate({ to: "/requests", search: { item: "", tab: "new" } });
  };

  if (p.action === "none") return null;
  const Icon = p.action === "remove" ? Trash2 : p.action === "add" ? FilePlus2 : PencilLine;
  return (
    <div className="rounded-xl border border-primary/30 bg-card p-3 text-sm shadow-sm">
      <p className="flex items-center gap-2 font-semibold">
        <Icon className="size-4 text-primary" aria-hidden />
        {title}
      </p>
      <dl className="mt-2 grid grid-cols-[7rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-xs">
        {p.action === "add" && (
          <>
            <dt className="text-muted-foreground">{tx("Section")}</dt>
            <dd>{p.quadrant ? qLabel(p.quadrant) : "—"}</dd>
          </>
        )}
        {(p.action === "add" || p.action === "move") && (
          <>
            <dt className="text-muted-foreground">{t("ring")}</dt>
            <dd>
              {current && p.action === "move" ? `${ringName(current.ring)} → ` : ""}
              {ringName(p.ring)}
            </dd>
          </>
        )}
        {fields.map((f) => (
          <div key={f} className="contents">
            <dt className="text-muted-foreground">{tl(FIELD_LABEL[f]!)}</dt>
            <dd className="line-clamp-4 whitespace-pre-wrap">
              {String(p[f as keyof ChangeProposal])}
            </dd>
          </div>
        ))}
      </dl>
      {done ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-success">
          <CheckCircle2 className="size-3.5" aria-hidden /> {tx("Saved")}
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap gap-2">
          {editor ? (
            <Confirm
              title={
                p.action === "remove"
                  ? tx("Remove {name}?", { name: current?.name ?? p.name })
                  : title
              }
              body={
                p.action === "remove"
                  ? tx("It disappears from the radar for everyone. The change is logged.")
                  : tx(
                      "This saves the change to the radar now, in your name. The change is logged.",
                    )
              }
              confirmLabel={p.action === "remove" ? tx("Remove") : tx("Apply")}
              danger={p.action === "remove"}
              onConfirm={() => void apply()}
              trigger={(open) => (
                <Button
                  size="sm"
                  variant={p.action === "remove" ? "destructive" : "default"}
                  disabled={busy}
                  onClick={open}
                >
                  {busy ? tx("Saving…") : tx("Apply to radar")}
                </Button>
              )}
            />
          ) : (
            <Button size="sm" onClick={asRequest}>
              {tx("Send as a request")}
            </Button>
          )}
          {current && (
            <Button size="sm" variant="outline" asChild>
              <Link to="/tech/$itemId" params={{ itemId: current.id }}>
                <ExternalLink className="size-3.5" /> {tx("Open")}
              </Link>
            </Button>
          )}
        </div>
      )}
      {!editor && !done && (
        <p className="mt-2 text-[11px] text-muted-foreground">
          {tx("You can't change the radar directly, so this becomes a request for a reviewer.")}
        </p>
      )}
    </div>
  );
}
