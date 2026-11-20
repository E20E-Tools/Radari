import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowRight, ExternalLink, Link2, Plus, Send, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { RingPill } from "@/components/analyze/AnalyzePage";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import type { RingId } from "@/lib/radar-types";
import {
  PROPOSAL_LABELS,
  RING_IDS,
  ringName,
  type AgendaItem,
  type ItemLink,
  type MeetingDetail,
  type Proposal,
} from "@/lib/committee";
import {
  addCommitteeComment,
  proposeCommitteeItem,
  setCommitteeItemLinks,
  type CommitteeItemPage,
} from "@/lib/committee-agenda.functions";
import { useCommitteeAction } from "./query";
import { Panel, StatusBadge } from "./ui";
import { field, fmtDate } from "./format";

const isRing = (r: string | null | undefined): r is RingId =>
  !!r && (RING_IDS as readonly string[]).includes(r);

const Ring = ({ r }: { r: string | null | undefined }) =>
  isRing(r) ? <RingPill ring={r} /> : <span className="text-sm text-muted-foreground">—</span>;

export function TechnologyPanel({ data }: { data: CommitteeItemPage }) {
  const { tl, tx } = useI18n();
  const label = useCategoryLabel();
  const t = data.technology;
  if (!t)
    return (
      <Panel id="it-tech" title={tx("Technology")}>
        <p className="text-sm text-muted-foreground">
          {data.item.itemId
            ? tx("This technology is no longer on the radar.")
            : tx("Not on the radar yet — approving an “Add” proposal creates it once applied.")}
        </p>
      </Panel>
    );
  return (
    <Panel
      id="it-tech"
      title={tx("Technology")}
      actions={
        data.item.itemId && (
          <Link
            to="/tech/$itemId"
            params={{ itemId: data.item.itemId }}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            {tx("Full details")} <ExternalLink aria-hidden="true" className="size-3" />
          </Link>
        )
      }
    >
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs text-muted-foreground">{tx("Current ring")}</dt>
          <dd className="mt-0.5">
            <Ring r={t.ring} />
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{tx("Quadrant")}</dt>
          <dd className="mt-0.5 text-foreground">{tl(label(t.quadrant as never)) || t.quadrant}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{tx("Licence")}</dt>
          <dd className="mt-0.5 text-foreground">{t.license || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{tx("Cybersecurity")}</dt>
          <dd className="mt-0.5 text-foreground">{t.securityStatus || "—"}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-xs text-muted-foreground">{tx("Owner")}</dt>
          <dd className="mt-0.5 text-foreground">{t.owner || "—"}</dd>
        </div>
      </dl>
      {t.description && (
        <p className="mt-3 whitespace-pre-line text-sm text-foreground">{tl(t.description)}</p>
      )}
      {data.assessment && (
        <div className="mt-4 rounded-lg border border-border p-3">
          <p className="text-xs font-medium text-muted-foreground">
            {tx("Latest assessment · {status} · {v}", {
              status: data.assessment.status,
              v: fmtDate(data.assessment.updatedAt),
            })}
          </p>
          <p className="mt-1 text-sm text-foreground">
            {tx("Score:")} <strong>{data.assessment.score ?? "—"}</strong>
            {data.assessment.score != null ? " / 100" : ""}
          </p>
          {data.assessment.rationale && (
            <p className="mt-1 text-sm text-muted-foreground">{data.assessment.rationale}</p>
          )}
        </div>
      )}
    </Panel>
  );
}

const editableProposal = (d: MeetingDetail, a: AgendaItem) =>
  d.meeting.status !== "finalized" && !a.outcome && !a.appliedAt;

export function ProposalPanel({ data }: { data: CommitteeItemPage }) {
  const { tl, tx } = useI18n();
  const { item: a, detail: d } = data;
  const { categories } = useRadarStore();
  const label = useCategoryLabel();
  const propose = useServerFn(proposeCommitteeItem);
  const { run, busy } = useCommitteeAction();
  const onRadar = !!a.itemId;
  const current = data.technology?.ring ?? (String(a.snapshot["ring"] ?? "") || null);
  const choices: Proposal[] = onRadar ? ["move", "keep", "remove"] : ["add", "keep"];
  const [f, setF] = useState({ proposal: "", quadrant: "", ring: "", note: "" });
  useEffect(
    () =>
      setF({
        proposal: a.proposal ?? "",
        quadrant: a.proposalQuadrant ?? String(a.snapshot["quadrant"] ?? ""),
        ring: a.proposalRing ?? "",
        note: a.proposalNote,
      }),
    [a.proposal, a.proposalQuadrant, a.proposalRing, a.proposalNote, a.snapshot],
  );
  const editable = editableProposal(d, a);
  const needsRing = f.proposal === "add" || f.proposal === "move";
  const ready =
    !f.proposal ||
    (f.proposal === "add"
      ? !!f.quadrant && !!f.ring
      : f.proposal === "move"
        ? !!f.ring && f.ring !== current
        : true);
  const proposedRing =
    a.proposal === "add" || a.proposal === "move"
      ? a.proposalRing
      : a.proposal === "keep"
        ? current
        : null;
  return (
    <Panel id="it-proposal" title={tx("Proposal")}>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-muted-foreground">{tx("Current")}</span>
        <Ring r={onRadar ? current : null} />
        <ArrowRight aria-hidden="true" className="size-4 text-muted-foreground" />
        <span className="text-muted-foreground">{tx("Proposed")}</span>
        {a.proposal === "remove" ? (
          <StatusBadge tone="danger">{tx("Remove")}</StatusBadge>
        ) : (
          <Ring r={proposedRing} />
        )}
        {a.proposal && <span className="text-foreground">· {tl(PROPOSAL_LABELS[a.proposal])}</span>}
        {a.proposal === "add" && a.proposalQuadrant && (
          <span className="text-muted-foreground">
            {tx("in")} {tl(label(a.proposalQuadrant as never)) || a.proposalQuadrant}
          </span>
        )}
      </div>
      {!editable && a.proposalNote && (
        <p className="mt-2 text-sm text-foreground">{a.proposalNote}</p>
      )}
      {editable ? (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            void run(
              () =>
                propose({
                  data: {
                    id: a.id,
                    proposal: (f.proposal || null) as Proposal | null,
                    quadrant: f.proposal === "add" ? f.quadrant || null : null,
                    ring: needsRing ? ((f.ring || null) as never) : null,
                    note: f.note,
                  },
                }),
              "Proposal saved",
            );
          }}
        >
          <label className="text-sm">
            {tx("Proposal")}
            <select
              className={field}
              value={f.proposal}
              onChange={(e) => setF({ ...f, proposal: e.target.value })}
            >
              <option value="">{tx("Not set")}</option>
              {choices.map((c) => (
                <option key={c} value={c}>
                  {tl(PROPOSAL_LABELS[c])}
                </option>
              ))}
            </select>
          </label>
          {f.proposal === "add" && (
            <label className="text-sm">
              {tx("Quadrant")}
              <select
                className={field}
                value={f.quadrant}
                onChange={(e) => setF({ ...f, quadrant: e.target.value })}
              >
                <option value="">{tx("Choose…")}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {needsRing && (
            <label className="text-sm">
              {f.proposal === "move" ? tx("To ring") : tx("Ring")}
              <select
                className={field}
                value={f.ring}
                onChange={(e) => setF({ ...f, ring: e.target.value })}
              >
                <option value="">{tx("Choose…")}</option>
                {RING_IDS.filter((r) => f.proposal !== "move" || r !== current).map((r) => (
                  <option key={r} value={r}>
                    {tl(ringName(r))}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="text-sm sm:col-span-3">
            {tx("Why (optional)")}
            <Textarea
              rows={2}
              maxLength={2000}
              value={f.note}
              onChange={(e) => setF({ ...f, note: e.target.value })}
            />
          </label>
          <div className="sm:col-span-3">
            <Button type="submit" size="sm" disabled={busy || !ready}>
              {tx("Save proposal")}
            </Button>
          </div>
        </form>
      ) : (
        !a.outcome &&
        d.meeting.status === "finalized" && (
          <p className="mt-2 text-sm text-muted-foreground">{tx("The minutes are finalized.")}</p>
        )
      )}
    </Panel>
  );
}

export function WhyPanel({ data }: { data: CommitteeItemPage }) {
  const { tx } = useI18n();
  const { item: a } = data;
  const s = a.snapshot;
  const lines: string[] = [];
  if (a.sourceKind === "request" && data.request) {
    lines.push(
      tx("Technology request ({kind}, {status}).", {
        kind: data.request.kind,
        status: data.request.status,
      }),
    );
    if (data.request.reason) lines.push(data.request.reason);
  } else if (a.sourceKind === "request")
    lines.push(
      tx("Technology request ({v}, {v2}).", {
        v: String(s["kind"] ?? ""),
        v2: String(s["status"] ?? ""),
      }),
    );
  if (a.sourceKind === "ai") {
    lines.push(tx("AI review draft for {v} — advisory only.", { v: String(s["period"] ?? "") }));
    if (s["reason"]) lines.push(String(s["reason"]));
  }
  if (a.sourceKind === "radar") lines.push("Added from the radar for review.");
  if (a.sourceKind === "new") lines.push("A technology that isn't on the radar yet.");
  if (data.technology?.rationale)
    lines.push(
      tx("Current radar rationale: {rationale}", { rationale: data.technology.rationale }),
    );
  return (
    <Panel id="it-why" title={tx("Why it's on the agenda")}>
      <div className="space-y-2 text-sm text-foreground">
        {lines.map((l, i) => (
          <p key={i} className="whitespace-pre-line">
            {l}
          </p>
        ))}
      </div>
    </Panel>
  );
}

export function DiscussionPanel({ data }: { data: CommitteeItemPage }) {
  const { tx } = useI18n();
  const add = useServerFn(addCommitteeComment);
  const { run, busy } = useCommitteeAction();
  const [body, setBody] = useState("");
  const locked = data.detail.meeting.status === "finalized";
  return (
    <Panel id="it-discussion" title={tx("Discussion ({length})", { length: data.comments.length })}>
      {data.comments.length ? (
        <ol className="space-y-3">
          {data.comments.map((c) => (
            <li key={c.id} className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">
                <strong className="text-foreground">{c.author}</strong> ·{" "}
                {fmtDate(c.createdAt, true)}
              </p>
              <p className="mt-1 whitespace-pre-line text-sm text-foreground">{c.body}</p>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-sm text-muted-foreground">
          {tx("No comments yet. Comments are kept in the record and can't be edited.")}
        </p>
      )}
      {!locked && (
        <form
          className="mt-3 space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await run(
              () => add({ data: { itemId: data.item.id, body } }),
              "Comment added",
            );
            if (r) setBody("");
          }}
        >
          <label className="block text-sm">
            <span className="sr-only">{tx("Add a comment")}</span>
            <Textarea
              rows={2}
              maxLength={2000}
              placeholder={tx("Add a comment…")}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
          <Button type="submit" size="sm" disabled={busy || !body.trim()}>
            <Send aria-hidden="true" /> {tx("Comment")}
          </Button>
        </form>
      )}
    </Panel>
  );
}

export function LinksPanel({ data }: { data: CommitteeItemPage }) {
  const { tl, tx } = useI18n();
  const save = useServerFn(setCommitteeItemLinks);
  const { run, busy } = useCommitteeAction();
  const [f, setF] = useState({ title: "", url: "" });
  const locked = data.detail.meeting.status === "finalized";
  const links = data.item.links;
  const commit = (next: ItemLink[], msg: string) =>
    run(() => save({ data: { id: data.item.id, links: next } }), msg);
  const validUrl = /^https:\/\/[^\s"<>@/]+(\/[^\s"<>]*)?$/.test(f.url.trim());
  return (
    <Panel id="it-links" title={tx("Attachments and links")}>
      {links.length ? (
        <ul className="space-y-1">
          {links.map((l, i) => (
            <li key={`${l.url}-${i}`} className="flex items-center gap-2 text-sm">
              <Link2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 truncate text-foreground underline-offset-4 hover:underline"
              >
                {tl(l.title)}
              </a>
              {!locked && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={tx("Remove link {title}", { title: l.title })}
                  onClick={() =>
                    void commit(
                      links.filter((_, j) => j !== i),
                      "Link removed",
                    )
                  }
                >
                  <Trash2 aria-hidden="true" className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {tx("No documents linked. Link ADRs, vendor documents or reports (https only).")}
        </p>
      )}
      {!locked && links.length < 10 && (
        <form
          className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await commit(
              [...links, { title: f.title.trim(), url: f.url.trim() }],
              "Link added",
            );
            if (r) setF({ title: "", url: "" });
          }}
        >
          <label className="text-sm">
            <span className="sr-only">{tx("Link title")}</span>
            <Input
              placeholder={tx("Title")}
              maxLength={120}
              value={f.title}
              onChange={(e) => setF({ ...f, title: e.target.value })}
            />
          </label>
          <label className="text-sm">
            <span className="sr-only">{tx("Link address")}</span>
            <Input
              placeholder="https://…"
              maxLength={500}
              value={f.url}
              onChange={(e) => setF({ ...f, url: e.target.value })}
            />
          </label>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={busy || !f.title.trim() || !validUrl}
          >
            <Plus aria-hidden="true" /> {tx("Add link")}
          </Button>
        </form>
      )}
    </Panel>
  );
}
