import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { CheckCircle2, ExternalLink, FilePlus2, Lock, PencilLine, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/gov/ui";
import type { ChangeProposal } from "@/lib/ai-tools";
import type { ProposalResult } from "@/lib/ai-tools.functions";
import {
  CHAT_FIELDS,
  CHAT_FIELD_KEYS,
  DENIAL_TEXT,
  PROBLEM_TEXT,
  checkValue,
  fieldDenial,
  isRequestable,
  nextTags,
  type ChatField,
  type Denial,
  type FieldProblem,
} from "@/lib/chat-edit";
import { useAuth } from "@/lib/auth";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import { RINGS, type RadarItem } from "@/lib/radar-types";
import { EMPTY_REQUEST, draftKey, serializeDraft, type RequestDraft } from "@/lib/requests";
import { useI18n } from "@/lib/i18n";

export type Proposal = ProposalResult;

/** One field this message would change, with the person's right to change it. */
interface FieldChange {
  field: ChatField | "tags";
  label: string;
  from: string;
  to: string;
  problem: FieldProblem | null;
  denial: Denial | null;
}

function fieldChanges(p: Proposal, current: RadarItem | undefined, today: string): FieldChange[] {
  const legacy = p.access?.legacyEditor ?? null;
  const cap = p.access?.capability ?? undefined;
  const out: FieldChange[] = [];
  for (const f of CHAT_FIELD_KEYS) {
    const to = String(p[f as keyof ChangeProposal] ?? "").trim();
    const from = String((current as Record<string, unknown> | undefined)?.[f] ?? "").trim();
    if (!to || to === from) continue;
    out.push({
      field: f,
      label: CHAT_FIELDS[f].label,
      from,
      to,
      problem: checkValue(f, to, today, p.access?.reviewLimit ?? null),
      denial: current ? fieldDenial(f, cap, legacy) : null,
    });
  }
  if (current && (p.addTags.length || p.removeTags.length)) {
    const tags = nextTags(current.tags ?? [], p.addTags, p.removeTags);
    if (tags.join("|") !== (current.tags ?? []).join("|"))
      out.push({
        field: "tags",
        label: "Tags",
        from: (current.tags ?? []).join(", "),
        to: tags.join(", "),
        problem: null,
        denial: fieldDenial("tags", cap, legacy),
      });
  }
  return out;
}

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
  const today = new Date().toISOString().slice(0, 10);
  const legacy = p.access?.legacyEditor ?? null;
  const cap = p.access?.capability;
  const changes = p.action === "edit" ? fieldChanges(p, current, today) : [];
  const allowed = changes.filter((c) => !c.problem && !c.denial);
  const deniedRequestable = changes.filter((c) => c.denial && isRequestable(c.field));
  const deniedOther = changes.filter((c) => c.denial && !isRequestable(c.field));
  const editor =
    p.action === "edit"
      ? allowed.length > 0
      : p.action === "move"
        ? legacy !== null
          ? legacy && canEdit
          : cap?.move === true
        : p.action === "remove"
          ? legacy !== null
            ? legacy && canEdit
            : cap?.delete === true
          : p.action === "add"
            ? legacy !== null
              ? legacy && canEdit
              : (p.access?.createQuadrants ?? []).includes(p.quadrant)
            : false;
  const addFields = (
    ["description", "rationale", "whenToUse", "whenNotToUse", "recommendedAlternative"] as const
  ).filter((f) => String(p[f] ?? "").trim());
  const ringName = (r: string) => (r ? t(`ring.${r}` as never) : "—");
  const title =
    p.action === "add"
      ? tx("Add {name}", { name: p.name })
      : p.action === "move"
        ? tx("Move {name}", { name: current?.name ?? p.name })
        : p.action === "edit"
          ? tx("Update {name}", { name: current?.name ?? p.name })
          : tx("Remove {name}", { name: current?.name ?? p.name });
  const reason = "Changed in Archy chat and confirmed by the person who asked";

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
      } else if (current && p.action === "move" && p.ring) {
        ok = await upsert(
          {
            ...current,
            ring: p.ring,
            status: RINGS.indexOf(p.ring) < RINGS.indexOf(current.ring) ? "moved-in" : "moved-out",
          },
          { reason, source: "modal" },
        );
      } else if (current && p.action === "edit" && allowed.length) {
        // Only the fields this person may change; the database checks them again on save.
        const next = { ...current } as unknown as Record<string, unknown>;
        for (const c of allowed)
          next[c.field] =
            c.field === "tags" ? nextTags(current.tags ?? [], p.addTags, p.removeTags) : c.to;
        ok = await upsert(next as unknown as RadarItem, { reason, source: "modal" });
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
              (editor ? deniedRequestable : changes.filter((c) => isRequestable(c.field))).map(
                (c) => [c.field, c.to],
              ),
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
        {p.action === "add" &&
          addFields.map((f) => (
            <div key={f} className="contents">
              <dt className="text-muted-foreground">{tl(CHAT_FIELDS[f].label)}</dt>
              <dd className="line-clamp-4 whitespace-pre-wrap">{String(p[f])}</dd>
            </div>
          ))}
        {changes.map((c) => (
          <div key={c.field} className="contents">
            <dt className="text-muted-foreground">{tl(c.label)}</dt>
            <dd className="min-w-0 space-y-0.5">
              {c.from && (
                <span className="block text-muted-foreground line-through [overflow-wrap:anywhere]">
                  {c.from.length > 160 ? `${c.from.slice(0, 160)}…` : c.from}
                </span>
              )}
              <span className="line-clamp-4 block whitespace-pre-wrap [overflow-wrap:anywhere]">
                {c.to}
              </span>
              {(c.problem || c.denial) && (
                <span className="flex items-start gap-1 text-[11px] text-destructive">
                  <Lock className="mt-0.5 size-3 shrink-0" aria-hidden />
                  {c.problem ? tl(PROBLEM_TEXT[c.problem]) : tl(DENIAL_TEXT[c.denial!])}
                </span>
              )}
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
                  {busy
                    ? tx("Saving…")
                    : p.action === "edit" && allowed.length < changes.length
                      ? tx("Apply {n} of {m} changes", { n: allowed.length, m: changes.length })
                      : tx("Apply to radar")}
                </Button>
              )}
            />
          ) : (
            (p.action !== "edit" || changes.some((c) => isRequestable(c.field))) && (
              <Button size="sm" onClick={asRequest}>
                {tx("Send as a request")}
              </Button>
            )
          )}
          {editor && p.action === "edit" && deniedRequestable.length > 0 && (
            <Button size="sm" variant="outline" onClick={asRequest}>
              {tx("Request the rest")}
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
      {!editor && !done && (p.action !== "edit" || changes.some((c) => isRequestable(c.field))) && (
        <p className="mt-2 text-[11px] text-muted-foreground">
          {tx("You can't make this change directly, so it becomes a request for a reviewer.")}
        </p>
      )}
      {!done && deniedOther.length > 0 && (
        <p className="mt-2 text-[11px] text-muted-foreground">
          {tx(
            "{fields} cannot be requested here. Ask the technology's owner or a section editor.",
            {
              fields: deniedOther.map((c) => tl(c.label)).join(", "),
            },
          )}
        </p>
      )}
      {p.action === "edit" && changes.length === 0 && (
        <p className="mt-2 text-[11px] text-muted-foreground">
          {tx("Nothing to change — the values are already the same.")}
        </p>
      )}
    </div>
  );
}
