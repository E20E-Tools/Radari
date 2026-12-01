import { useId, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  aiAdrReview,
  aiCommitteeQuestions,
  aiDuplicateCheck,
  aiImpactAnalysis,
  aiOwnerSuggestion,
  aiRequestWriter,
} from "@/lib/ai-architecture.functions";
import {
  ADR_SECTIONS,
  groupQuestions,
  impactIsEmpty,
  requestIdFrom,
  resolvePicks,
  type AdrDraft,
  type AdrReview,
  type CommitteeQuestions,
  type DuplicateAdvice,
  type DuplicateCandidate,
  type FactsResult,
  type ImpactAdvice,
  type ImpactFacts,
  type OwnerAdvice,
  type OwnerFacts,
  type RequestDraftSuggestion,
  type Ring,
} from "@/lib/ai-architecture";
import { useAuth } from "@/lib/auth";
import { FeatureGate } from "@/lib/feature-provider";
import { useCategoryLabel, useRadarStore } from "@/lib/radar-store";
import { RINGS } from "@/lib/radar-types";
import { EMPTY_REQUEST, draftKey, serializeDraft, type RequestDraft } from "@/lib/requests";
import { AiCard, BulletList } from "./AiCard";
import { useAiTool } from "./use-ai-tool";

const fieldClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";
const RING_LABEL: Record<Ring, string> = {
  adopt: "Adopt",
  trial: "Trial",
  assess: "Assess",
  hold: "Hold",
};
const UNAVAILABLE =
  "The AI could not answer right now, so only the recorded facts are shown. Try again later.";

function Field({ label, children, id }: { label: string; children: ReactNode; id: string }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
function Heading({ children }: { children: ReactNode }) {
  return <p className="font-medium">{children}</p>;
}
function Badge({ children, tone }: { children: ReactNode; tone: "good" | "warn" | "bad" }) {
  const cls =
    tone === "good"
      ? "bg-primary/10 text-primary-ink"
      : tone === "warn"
        ? "bg-warning/15 text-foreground"
        : "bg-destructive/10 text-destructive";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}
const copyText = (text: string) =>
  void navigator.clipboard
    .writeText(text)
    .then(() => toast.success("Copied"))
    .catch(() => toast.error("Could not copy. Select the text instead."));

/**
 * Like useAiTool, for assistants that also return facts: on an AI failure the facts collected from
 * the radar are kept and shown with the error, so the person is never left with nothing.
 */
function useFactsTool<A extends object, F, T>(
  fn: (o: { data: A & { requestId: string } }) => Promise<FactsResult<F, T>>,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [facts, setFacts] = useState<F | null>(null);
  const [ai, setAi] = useState<T | null>(null);
  const gen = useRef(0);
  const run = async (args: A) => {
    const g = ++gen.current;
    setBusy(true);
    setError("");
    setAi(null);
    setFacts(null);
    try {
      const r = await fn({ data: { ...args, requestId: `ai-${crypto.randomUUID()}` } });
      if (g !== gen.current) return;
      if (r.ok) {
        setFacts(r.value.facts);
        setAi(r.value.ai);
      } else {
        setFacts(r.facts ?? null);
        setError(r.facts ? `${r.error} ${UNAVAILABLE}` : r.error || "The AI could not answer.");
      }
    } catch {
      if (g === gen.current) setError("Could not reach the AI service. Try again.");
    } finally {
      if (g === gen.current) setBusy(false);
    }
  };
  return { busy, error, facts, ai, run };
}

function TechSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const { items } = useRadarStore();
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <select id={id} className={fieldClass} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose a technology</option>
      {sorted.map((i) => (
        <option key={i.id} value={i.id}>
          {i.name} ({RING_LABEL[i.ring]})
        </option>
      ))}
    </select>
  );
}

// ---------- 1. ADR review ----------
const ADR_LABEL: Record<(typeof ADR_SECTIONS)[number], string> = {
  title: "Title",
  context: "Context",
  decision: "Decision",
  consequences: "Consequences",
  alternatives: "Options considered",
};
const VERDICT: Record<AdrReview["verdict"], [string, "good" | "warn" | "bad"]> = {
  sound: ["Looks sound", "good"],
  needs_work: ["Needs work", "warn"],
  conflicts: ["Conflicts with the radar", "bad"],
};
export function AdrReviewCard() {
  const base = useId();
  const [draft, setDraft] = useState<AdrDraft>({
    title: "",
    context: "",
    decision: "",
    consequences: "",
    alternatives: "",
  });
  const tool = useAiTool<{ draft: AdrDraft }, AdrReview>(useServerFn(aiAdrReview) as never);
  const v = tool.value;
  const ready = draft.title.trim().length >= 3 && draft.decision.trim().length >= 20;
  return (
    <AiCard
      title="ADR review"
      description="Paste a draft architecture decision record. The review checks it against the radar and earlier committee decisions."
      action="Review draft"
      busy={tool.busy}
      error={tool.error}
      onRun={() => {
        if (!ready) {
          toast.error("Add a title and a decision of at least 20 characters first.");
          return;
        }
        void tool.run({ draft });
      }}
    >
      <div className="space-y-2">
        {ADR_SECTIONS.map((k) => (
          <Field key={k} id={`${base}-${k}`} label={ADR_LABEL[k]}>
            {k === "title" ? (
              <Input
                id={`${base}-${k}`}
                maxLength={200}
                value={draft[k]}
                onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
              />
            ) : (
              <Textarea
                id={`${base}-${k}`}
                rows={k === "decision" ? 4 : 3}
                maxLength={4000}
                value={draft[k]}
                onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
              />
            )}
          </Field>
        ))}
      </div>
      {v && (
        <div className="space-y-2 border-t border-border pt-3" aria-live="polite">
          <p>
            <Badge tone={VERDICT[v.verdict][1]}>{VERDICT[v.verdict][0]}</Badge>
          </p>
          <p>{v.summary}</p>
          {v.conflicts.length > 0 && (
            <div>
              <Heading>Conflicts</Heading>
              <BulletList items={v.conflicts.map((c) => `${c.technology}: ${c.issue}`)} />
            </div>
          )}
          {v.relatedDecisions.length > 0 && (
            <div>
              <Heading>Earlier decisions to cite</Heading>
              <BulletList items={v.relatedDecisions} />
            </div>
          )}
          {v.missing.length > 0 && (
            <div>
              <Heading>Still missing</Heading>
              <BulletList items={v.missing} />
            </div>
          )}
          {v.suggestions.length > 0 && (
            <div>
              <Heading>Suggested edits</Heading>
              <BulletList items={v.suggestions} />
            </div>
          )}
        </div>
      )}
    </AiCard>
  );
}

// ---------- 2. Ring-move impact ----------
const SEVERITY: Record<ImpactAdvice["severity"], [string, "good" | "warn" | "bad"]> = {
  low: ["Low impact", "good"],
  medium: ["Medium impact", "warn"],
  high: ["High impact", "bad"],
};
function ImpactFactsList({ f }: { f: ImpactFacts }) {
  if (impactIsEmpty(f))
    return (
      <p className="text-muted-foreground">
        Nothing recorded on the radar depends on {f.technology}. Teams may still use it without
        recording it.
      </p>
    );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <Heading>Teams using it</Heading>
        <BulletList
          items={[
            ...f.teams.map((t) => `${t.name} (${t.status})`),
            ...(f.teamsNote ? [`Noted on the technology: ${f.teamsNote}`] : []),
          ]}
          empty="None recorded"
        />
      </div>
      <div>
        <Heading>Open requests</Heading>
        <BulletList
          items={f.openRequests.map((r) => `${r.created}: ${r.kind} (${r.status})`)}
          empty="None"
        />
      </div>
      <div>
        <Heading>Its relations</Heading>
        <BulletList
          items={f.relations.map((r) => `${r.type.replace(/_/g, " ")} ${r.with} (${r.withRing})`)}
          empty="None"
        />
      </div>
      <div>
        <Heading>Linked from</Heading>
        <BulletList
          items={f.linkedFrom.map((r) => `${r.from} (${r.fromRing}) ${r.type.replace(/_/g, " ")}`)}
          empty="None"
        />
      </div>
    </div>
  );
}
export function ImpactAnalysisAssistant() {
  const base = useId();
  const { items } = useRadarStore();
  const [itemId, setItemId] = useState("");
  const current = items.find((i) => i.id === itemId);
  const [toRing, setToRing] = useState<Ring>("hold");
  const tool = useFactsTool<{ itemId: string; toRing: Ring }, ImpactFacts, ImpactAdvice>(
    useServerFn(aiImpactAnalysis) as never,
  );
  const target = current && current.ring === toRing ? null : toRing;
  return (
    <AiCard
      title="Ring move impact"
      description="Before a technology moves ring (for example to Hold), list the teams, requests and related technologies it affects."
      action="Analyse impact"
      busy={tool.busy}
      error={tool.error}
      onRun={() => {
        if (!current || !target) {
          toast.error("Choose a technology and a different ring first.");
          return;
        }
        void tool.run({ itemId: current.id, toRing: target });
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Field id={`${base}-item`} label="Technology">
          <TechSelect id={`${base}-item`} value={itemId} onChange={setItemId} />
        </Field>
        <Field id={`${base}-ring`} label="Move to">
          <select
            id={`${base}-ring`}
            className={fieldClass}
            value={toRing}
            onChange={(e) => setToRing(e.target.value as Ring)}
          >
            {RINGS.map((r) => (
              <option key={r} value={r} disabled={current?.ring === r}>
                {RING_LABEL[r]}
                {current?.ring === r ? " (current)" : ""}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {(tool.facts || tool.ai) && (
        <div className="space-y-2 border-t border-border pt-3" aria-live="polite">
          {tool.ai && (
            <>
              <p>
                <Badge tone={SEVERITY[tool.ai.severity][1]}>{SEVERITY[tool.ai.severity][0]}</Badge>
              </p>
              <p>{tool.ai.summary}</p>
            </>
          )}
          {tool.facts && <ImpactFactsList f={tool.facts} />}
          {tool.ai && tool.ai.affected.length > 0 && (
            <div>
              <Heading>How each is affected</Heading>
              <BulletList items={tool.ai.affected.map((a) => `${a.who}: ${a.how}`)} />
            </div>
          )}
          {tool.ai && tool.ai.actions.length > 0 && (
            <div>
              <Heading>Next steps</Heading>
              <BulletList items={tool.ai.actions} />
            </div>
          )}
          {tool.ai && tool.ai.risks.length > 0 && (
            <div>
              <Heading>Risks</Heading>
              <BulletList items={tool.ai.risks} />
            </div>
          )}
        </div>
      )}
    </AiCard>
  );
}

// ---------- 3. Duplicate detector ----------
const DUP_VERDICT: Record<DuplicateAdvice["verdict"], [string, "good" | "warn" | "bad"]> = {
  distinct: ["No duplicate found", "good"],
  overlap: ["Overlaps an existing entry", "warn"],
  duplicate: ["Likely duplicate", "bad"],
};
export function DuplicateCheckCard() {
  const base = useId();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const tool = useFactsTool<
    { target: { name: string; description: string } },
    DuplicateCandidate[],
    DuplicateAdvice
  >(useServerFn(aiDuplicateCheck) as never);
  return (
    <AiCard
      title="Duplicate detector"
      description="Check whether a technology you want to propose is already on the radar or in an open request."
      action="Check for duplicates"
      busy={tool.busy}
      error={tool.error}
      onRun={() => {
        if (name.trim().length < 2) {
          toast.error("Enter the technology's name first.");
          return;
        }
        void tool.run({ target: { name: name.trim(), description: description.trim() } });
      }}
    >
      <div className="space-y-2">
        <Field id={`${base}-name`} label="Technology name">
          <Input
            id={`${base}-name`}
            maxLength={150}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field id={`${base}-desc`} label="What it does (optional)">
          <Textarea
            id={`${base}-desc`}
            rows={3}
            maxLength={5000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </Field>
      </div>
      {(tool.facts || tool.ai) && (
        <div className="space-y-2 border-t border-border pt-3" aria-live="polite">
          {tool.ai && (
            <>
              <p>
                <Badge tone={DUP_VERDICT[tool.ai.verdict][1]}>
                  {DUP_VERDICT[tool.ai.verdict][0]}
                </Badge>
              </p>
              <p>{tool.ai.summary}</p>
              <BulletList
                items={tool.ai.matches.map((m) => `${m.name} (${m.relation}): ${m.why}`)}
              />
            </>
          )}
          {tool.facts && tool.facts.length > 0 && (
            <div>
              <Heading>Similar by name and description</Heading>
              <BulletList
                items={tool.facts.map(
                  (c) =>
                    `${c.name} — ${c.kind === "request" ? "open request" : (RING_LABEL[c.ring as Ring] ?? c.ring)}, ${Math.round(c.score * 100)}% similar`,
                )}
              />
            </div>
          )}
        </div>
      )}
    </AiCard>
  );
}

// ---------- 4. Request-writing assistant ----------
export function RequestWriterCard() {
  const base = useId();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { items } = useRadarStore();
  const sectionLabel = useCategoryLabel();
  const [kind, setKind] = useState<"add" | "move">("add");
  const [itemId, setItemId] = useState("");
  const [notes, setNotes] = useState("");
  const tool = useAiTool<
    { kind: "add" | "move"; itemId?: string; notes: string },
    RequestDraftSuggestion
  >(useServerFn(aiRequestWriter) as never);
  const v = tool.value;
  const openAsRequest = () => {
    if (!v || !user) return;
    const draft: RequestDraft = {
      ...EMPTY_REQUEST,
      kind,
      itemId: kind === "move" ? itemId : "",
      name: kind === "add" ? v.name : "",
      quadrant: kind === "add" ? v.quadrant : "",
      ring: v.ring,
      description: v.description,
      opportunities: v.opportunities,
      reason: v.reason,
    };
    try {
      localStorage.setItem(draftKey(user.id), serializeDraft(1, draft));
    } catch {
      toast.error("Could not prepare the request in this browser.");
      return;
    }
    void navigate({ to: "/requests", search: { tab: "new" } });
  };
  return (
    <AiCard
      title="Request-writing assistant"
      description="Describe what you need in your own words. The assistant drafts a clear, complete request that you review before sending."
      action="Draft request"
      busy={tool.busy}
      error={tool.error}
      onRun={() => {
        if (notes.trim().length < 15) {
          toast.error("Write a few sentences about what you need first.");
          return;
        }
        if (kind === "move" && !items.some((i) => i.id === itemId)) {
          toast.error("Choose the technology to move.");
          return;
        }
        void tool.run({ kind, notes: notes.trim(), ...(kind === "move" ? { itemId } : {}) });
      }}
    >
      <div className="space-y-2">
        <div className="grid gap-2 sm:grid-cols-2">
          <Field id={`${base}-kind`} label="Request type">
            <select
              id={`${base}-kind`}
              className={fieldClass}
              value={kind}
              onChange={(e) => setKind(e.target.value as "add" | "move")}
            >
              <option value="add">Add a new technology</option>
              <option value="move">Move a technology to another ring</option>
            </select>
          </Field>
          {kind === "move" && (
            <Field id={`${base}-item`} label="Technology">
              <TechSelect id={`${base}-item`} value={itemId} onChange={setItemId} />
            </Field>
          )}
        </div>
        <Field id={`${base}-notes`} label="Your notes">
          <Textarea
            id={`${base}-notes`}
            rows={4}
            maxLength={4000}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="What it is, who would use it, why now, anything you already tried"
          />
        </Field>
      </div>
      {v && (
        <div className="space-y-2 border-t border-border pt-3" aria-live="polite">
          <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[9rem_1fr]">
            {(
              [
                ["Technology", v.name],
                ["Section", v.quadrant ? sectionLabel(v.quadrant) : "To choose"],
                ["Ring", RING_LABEL[v.ring]],
                ["Description", v.description],
                ["Use at the company", v.opportunities],
                ["Reason", v.reason],
              ] as [string, string][]
            ).map(([k, val]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">{val}</dd>
              </div>
            ))}
          </dl>
          {v.stillMissing.length > 0 && (
            <div>
              <Heading>A reviewer will still ask for</Heading>
              <BulletList items={v.stillMissing} />
            </div>
          )}
          <Button type="button" size="sm" onClick={openAsRequest} disabled={!user}>
            Open as a request
          </Button>
        </div>
      )}
    </AiCard>
  );
}

// ---------- 5. Committee question prep ----------
export function CommitteeQuestionsCard({ initialRequest = "" }: { initialRequest?: string }) {
  const base = useId();
  const [ref, setRef] = useState(initialRequest);
  const tool = useAiTool<{ techRequestId: string }, CommitteeQuestions>(
    useServerFn(aiCommitteeQuestions) as never,
  );
  const v = tool.value;
  const groups = v ? groupQuestions(v.questions) : [];
  const asText = v
    ? [
        v.summary,
        ...groups.flatMap((g) => [`\n${g.label}`, ...g.questions.map((q) => `- ${q.question}`)]),
        ...(v.missingEvidence.length
          ? ["\nEvidence to ask for", ...v.missingEvidence.map((m) => `- ${m}`)]
          : []),
      ].join("\n")
    : "";
  return (
    <AiCard
      title="Committee question prep"
      description="Draft the questions the committee should ask about a request before it votes."
      action="Prepare questions"
      busy={tool.busy}
      error={tool.error}
      onRun={() => {
        const id = requestIdFrom(ref);
        if (!id) {
          toast.error("Paste the request's link or ID first.");
          return;
        }
        void tool.run({ techRequestId: id });
      }}
    >
      <Field id={`${base}-req`} label="Request link or ID">
        <Input
          id={`${base}-req`}
          maxLength={300}
          value={ref}
          onChange={(e) => setRef(e.target.value)}
          placeholder="https://…/requests/…"
        />
      </Field>
      {v && (
        <div className="space-y-2 border-t border-border pt-3" aria-live="polite">
          <p>{v.summary}</p>
          {groups.map((g) => (
            <div key={g.theme}>
              <Heading>{g.label}</Heading>
              <ul className="list-disc space-y-1 ps-5">
                {g.questions.map((q, i) => (
                  <li key={i}>
                    {q.question} <span className="text-muted-foreground">— {q.why}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          {v.missingEvidence.length > 0 && (
            <div>
              <Heading>Evidence to ask for</Heading>
              <BulletList items={v.missingEvidence} />
            </div>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => copyText(asText)}>
            <Copy className="size-4" aria-hidden />
            Copy questions
          </Button>
        </div>
      )}
    </AiCard>
  );
}

// ---------- 6. Owner suggestion ----------
export function OwnerSuggestionCard() {
  const base = useId();
  const [itemId, setItemId] = useState("");
  const tool = useFactsTool<{ itemId: string }, OwnerFacts, OwnerAdvice>(
    useServerFn(aiOwnerSuggestion) as never,
  );
  const f = tool.facts;
  const picks = f && tool.ai ? resolvePicks(tool.ai.picks, f.candidates) : [];
  return (
    <AiCard
      title="Owner suggestion"
      description="Proposes a likely owner from past edits, requests and the owners of related technologies and teams. Admins only."
      action="Suggest owner"
      busy={tool.busy}
      error={tool.error}
      onRun={() => {
        if (!itemId) {
          toast.error("Choose a technology first.");
          return;
        }
        void tool.run({ itemId });
      }}
    >
      <Field id={`${base}-item`} label="Technology">
        <TechSelect id={`${base}-item`} value={itemId} onChange={setItemId} />
      </Field>
      {f && (
        <div className="space-y-2 border-t border-border pt-3" aria-live="polite">
          {f.currentOwner && (
            <p className="text-muted-foreground">
              This technology already has an owner; the current owner is not listed.
            </p>
          )}
          {tool.ai && <p>{tool.ai.summary}</p>}
          {picks.length > 0 && (
            <div>
              <Heading>Suggested</Heading>
              <BulletList
                items={picks.map(
                  (p) => `${p.candidate.email || "Account without email"}: ${p.why}`,
                )}
              />
            </div>
          )}
          {tool.ai?.ownerTeam && (
            <p>
              <span className="text-muted-foreground">Team to co-own it: </span>
              {tool.ai.ownerTeam}
            </p>
          )}
          {f.candidates.length > 0 && (
            <div className="overflow-x-auto">
              <table className="table-stack w-full text-left text-xs">
                <caption className="sr-only">Past activity of each candidate</caption>
                <thead>
                  <tr className="text-muted-foreground">
                    <th scope="col" className="py-1 pe-2 font-medium">
                      Account
                    </th>
                    <th scope="col" className="py-1 pe-2 font-medium">
                      Edits
                    </th>
                    <th scope="col" className="py-1 pe-2 font-medium">
                      Last edit
                    </th>
                    <th scope="col" className="py-1 pe-2 font-medium">
                      Requests
                    </th>
                    <th scope="col" className="py-1 pe-2 font-medium">
                      Owns related
                    </th>
                    <th scope="col" className="py-1 font-medium">
                      Owns teams using it
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {f.candidates.map((c) => (
                    <tr key={c.userId} className="border-t border-border">
                      <td className="py-1 pe-2 [overflow-wrap:anywhere]">{c.email || "—"}</td>
                      <td className="py-1 pe-2">{c.edits}</td>
                      <td className="py-1 pe-2">{c.lastEdit || "—"}</td>
                      <td className="py-1 pe-2">{c.requests}</td>
                      <td className="py-1 pe-2">{c.ownsRelated}</td>
                      <td className="py-1">{c.ownsTeamUsing}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Assign the owner in Settings › People › Technology permissions.
          </p>
        </div>
      )}
    </AiCard>
  );
}

/** Every assistant the person may use, each behind its own switch. */
export function ArchitectureAssistants({ request = "" }: { request?: string }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <FeatureGate feature="ai_adr_review">
        <AdrReviewCard />
      </FeatureGate>
      <FeatureGate feature="ai_impact_analysis">
        <ImpactAnalysisAssistant />
      </FeatureGate>
      <FeatureGate feature="ai_duplicate_check">
        <DuplicateCheckCard />
      </FeatureGate>
      <FeatureGate feature="ai_request_writer">
        <RequestWriterCard />
      </FeatureGate>
      <FeatureGate feature="ai_committee_questions">
        <CommitteeQuestionsCard initialRequest={request} />
      </FeatureGate>
      <FeatureGate feature="ai_owner_suggestion">
        <OwnerSuggestionCard />
      </FeatureGate>
    </div>
  );
}
