import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { PageHeading } from "@/components/PageHeading";
import { RequestAiAdvice } from "@/components/RequestAiAdvice";
import { GovernancePanel } from "@/components/GovernancePanel";
import { RequestTechnologyForm } from "./RequestTechnologyForm";
import {
  listTechnologyRequests,
  replyTechnologyRequest,
} from "@/lib/technology-requests.functions";
import { decideRequestWorkspace } from "@/lib/request-workspace.functions";
import { safeCsvCell } from "@/lib/item-field-rules";
import { useAuth } from "@/lib/auth";
import type { RequestAccess } from "@/lib/request-workspace";
import type { TechnologyRequest } from "@/lib/technology-requests";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Download, Plus, Pencil, ShieldCheck } from "lucide-react";
import { formatDate, formatDateTime } from "@/lib/format-date";
const input = "rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";
const state = (r: TechnologyRequest) =>
  r.published_at
    ? "Applied"
    : r.stage === "security"
      ? "Cybersecurity review"
      : r.status === "needs_info"
        ? "Information needed"
        : r.status === "rejected"
          ? "Rejected"
          : r.status === "approved"
            ? "Approved — awaiting application"
            : "Admin review";
export function RequestWorkspace({
  access,
  initialItem = "",
  initialName = "",
  initialTab,
}: {
  access: RequestAccess;
  initialItem?: string;
  initialName?: string;
  initialTab?: string | undefined;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const load = useServerFn(listTechnologyRequests);
  const query = useQuery({
    queryKey: ["technology-requests", "workspace"],
    queryFn: () => load({ data: { review: true } }),
    refetchInterval: 15000,
  });
  const [tab, setTab] = useState(
    initialTab === "new" || initialItem || initialName
      ? "new"
      : initialTab === "review" && access.admin
        ? "review"
        : "mine",
  );
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [department, setDepartment] = useState("");
  const [expanded, setExpanded] = useState("");
  const [edit, setEdit] = useState<TechnologyRequest | null>(null);
  const done = () => {
    setEdit(null);
    setTab("mine");
    void qc.invalidateQueries({ queryKey: ["technology-requests"] });
  };
  const rows = (query.data ?? []).filter(
    (r) =>
      (!search ||
        `${r.payload.name} ${r.payload.requesterName}`
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (!status || state(r) === status) &&
      (!department || r.payload.quadrant === department) &&
      (tab !== "review" || (r.status === "pending" && r.stage !== "security")) &&
      (tab !== "security" || r.stage === "security"),
  );
  const exportRows = () => {
    const text = [
      ["Technology", "Type", "Status", "Department", "Requester", "Created", "Updated"],
      ...rows.map((r) => [
        r.payload.name,
        r.kind,
        state(r),
        r.payload.quadrant,
        r.payload.requesterName,
        r.created_at,
        r.updated_at,
      ]),
    ]
      .map((r) => r.map(safeCsvCell).join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "technology-requests.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="mx-auto max-w-6xl space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <PageHeading>Requests</PageHeading>
        {(access.staff || access.quadrants.length > 0 || access.editableItems.length > 0) && (
          <Button
            onClick={() => {
              setEdit(null);
              setTab("new");
            }}
          >
            <Plus className="size-4" />
            New request
          </Button>
        )}
      </div>
      <Tabs
        value={tab}
        onValueChange={(v) => {
          setEdit(null);
          setTab(v);
        }}
      >
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="mine">Requests</TabsTrigger>
          {(access.staff || access.quadrants.length > 0 || access.editableItems.length > 0) && (
            <TabsTrigger value="new">New request</TabsTrigger>
          )}
          {access.admin && <TabsTrigger value="review">Admin review</TabsTrigger>}
          {(access.admin || access.cybersecurity) && (
            <TabsTrigger value="security">
              <ShieldCheck className="size-4" />
              Cybersecurity
            </TabsTrigger>
          )}
          <TabsTrigger value="reports">Reports</TabsTrigger>
        </TabsList>
        <TabsContent value="new">
          <RequestTechnologyForm
            access={access}
            initialItem={initialItem}
            initialName={initialName}
            done={done}
          />
        </TabsContent>
        {["mine", "review", "security", "reports"].map((t) => (
          <TabsContent value={t} key={t} className="space-y-4">
            {query.isPending && <p role="status">Loading requests…</p>}
            {query.isError && (
              <p role="alert" className="text-destructive">
                Could not load requests.{" "}
                <Button variant="outline" onClick={() => void query.refetch()}>
                  Retry
                </Button>
              </p>
            )}
            <div className="flex flex-wrap gap-3 border-b border-border py-4">
              <input
                aria-label="Search requests"
                className={`${input} min-w-48 flex-1`}
                placeholder="Search requests"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                aria-label="Request status"
                className={input}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">All statuses</option>
                {[
                  "Admin review",
                  "Cybersecurity review",
                  "Information needed",
                  "Applied",
                  "Approved — awaiting application",
                  "Rejected",
                ].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <select
                aria-label="Request department"
                className={input}
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              >
                <option value="">All departments</option>
                {[...new Set((query.data ?? []).map((r) => r.payload.quadrant))].map((q) => (
                  <option key={q}>{q}</option>
                ))}
              </select>
            </div>
            {t === "reports" ? (
              <>
                <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                  {[
                    "Admin review",
                    "Cybersecurity review",
                    "Information needed",
                    "Applied",
                    "Approved — awaiting application",
                    "Rejected",
                  ].map((s) => (
                    <div className="border-b border-border py-3" key={s}>
                      <p className="text-sm text-muted-foreground">{s}</p>
                      <p className="text-2xl font-semibold">
                        {rows.filter((r) => state(r) === s).length}
                      </p>
                    </div>
                  ))}
                </div>
                <Button variant="outline" onClick={exportRows} disabled={!rows.length}>
                  <Download className="size-4" />
                  Export requests
                </Button>
                <div className="overflow-x-auto pb-20 sm:pb-0">
                  <table className="table-stack w-full text-start text-sm">
                    <thead>
                      <tr>
                        {["Technology", "Status", "Department", "Created"].map((h) => (
                          <th className="p-3 text-start" key={h}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className="border-t border-border">
                          <td className="p-3">{r.payload.name}</td>
                          <td className="p-3">{state(r)}</td>
                          <td className="p-3">{r.payload.quadrant}</td>
                          <td className="p-3">{formatDate(r.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <>
                <p role="status" className="text-sm text-muted-foreground">
                  {rows.length} requests
                </p>
                {!rows.length && !query.isPending && <p>No matching requests.</p>}
                {rows.map((r) => (
                  <article
                    className="min-w-0 rounded-lg border border-border bg-card p-4"
                    key={r.id}
                  >
                    <div className="flex flex-wrap justify-between gap-3">
                      <div>
                        <h2 className="break-words font-semibold">{r.payload.name}</h2>
                        <p className="text-sm text-muted-foreground">
                          {r.kind === "add" ? "New technology" : "Technology change"} ·{" "}
                          {r.payload.quadrant} · {r.payload.requesterName}
                        </p>
                      </div>
                      <span className="text-sm font-semibold">{state(r)}</span>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={expanded === r.id}
                        onClick={() => setExpanded(expanded === r.id ? "" : r.id)}
                      >
                        Details & history
                      </Button>
                      {!r.published_at &&
                        r.status !== "rejected" &&
                        (access.staff ||
                          r.user_id === user?.id ||
                          access.quadrants.includes(r.payload.quadrant)) &&
                        (r.payload as { workflow?: string }).workflow === "v2" && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEdit(r);
                              setExpanded(r.id);
                            }}
                          >
                            <Pencil className="size-4" />
                            Edit request
                          </Button>
                        )}
                    </div>
                    {expanded === r.id && (
                      <div className="mt-4 space-y-4 border-t border-border pt-4">
                        {edit?.id === r.id ? (
                          <RequestTechnologyForm request={r} access={access} done={done} />
                        ) : (
                          <>
                            <dl className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <dt className="text-xs text-muted-foreground">
                                  Request justification
                                </dt>
                                <dd className="whitespace-pre-wrap break-words text-sm">
                                  {r.payload.reason}
                                </dd>
                              </div>
                              <div>
                                <dt className="text-xs text-muted-foreground">
                                  Company use opportunities
                                </dt>
                                <dd className="whitespace-pre-wrap break-words text-sm">
                                  {r.payload.opportunities}
                                </dd>
                              </div>
                              {Object.entries(
                                (r.payload as { item?: Record<string, unknown> }).item ?? r.payload,
                              )
                                .filter(
                                  ([k]) =>
                                    ![
                                      "id",
                                      "nameAr",
                                      "descriptionAr",
                                      "rationaleAr",
                                      "history",
                                      "pos",
                                      "workflow",
                                    ].includes(k),
                                )
                                .map(([k, v]) => (
                                  <div key={k}>
                                    <dt className="text-xs text-muted-foreground">
                                      {k === "techChampion"
                                        ? "Owner"
                                        : k === "teamsUsing"
                                          ? "Department"
                                          : k === "strategyObjective"
                                            ? "Strategy Objective"
                                            : k}
                                    </dt>
                                    <dd className="break-words whitespace-pre-wrap text-sm">
                                      {Array.isArray(v)
                                        ? v.join(", ")
                                        : typeof v === "object"
                                          ? JSON.stringify(v)
                                          : String(v ?? "—")}
                                    </dd>
                                  </div>
                                ))}
                            </dl>
                            <ol className="space-y-3 border-s border-border ps-4">
                              {r.conversation.map((m, i) => (
                                <li key={i}>
                                  <p className="text-xs text-muted-foreground">
                                    {m.author} · {formatDateTime(m.date)}
                                  </p>
                                  <p className="whitespace-pre-wrap break-words text-sm">
                                    {m.message}
                                  </p>
                                </li>
                              ))}
                            </ol>
                            {r.published_at && r.item_id && (
                              <Button asChild variant="outline">
                                <Link to="/tech/$itemId" params={{ itemId: r.item_id }}>
                                  View technology
                                </Link>
                              </Button>
                            )}
                            {!r.published_at && r.status !== "rejected" && (
                              <>
                                <RequestAiAdvice request={r} review={access.admin} />
                                {r.user_id === user?.id && r.status === "needs_info" && (
                                  <RequestReply id={r.id} done={done} />
                                )}
                                {(r.payload as { workflow?: string }).workflow !== "v2" &&
                                  access.admin && <GovernancePanel request={r} />}
                                {(r.payload as { workflow?: string }).workflow === "v2" &&
                                  (access.admin ||
                                    (access.cybersecurity && r.stage === "security")) && (
                                    <RequestDecision request={r} access={access} done={done} />
                                  )}
                              </>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
function RequestReply({ id, done }: { id: string; done: () => void }) {
  const reply = useServerFn(replyTechnologyRequest);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try {
          await reply({ data: { id, message } });
          done();
        } catch {
          setError("Could not send your reply. Your message has been kept.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block text-sm">
        Additional information
        <textarea
          className={`${input} mt-1 w-full`}
          required
          maxLength={5000}
          value={message}
          disabled={busy}
          onChange={(e) => setMessage(e.target.value)}
        />
      </label>
      <Button disabled={busy || !message.trim()}>Send reply</Button>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
function RequestDecision({
  request: r,
  access,
  done,
}: {
  request: TechnologyRequest;
  access: RequestAccess;
  done: () => void;
}) {
  const act = useServerFn(decideRequestWorkspace);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="space-y-3 border-t border-border pt-4">
      <label className="block text-sm">
        Review notes
        <textarea
          aria-label="Review notes"
          className={`${input} mt-1 w-full`}
          rows={3}
          maxLength={5000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        {(
          [
            ...(r.stage === "security" && access.cybersecurity
              ? [["security_approve", "Cybersecurity approve"]]
              : r.stage !== "security" && access.admin
                ? [["approve", "Approve"]]
                : []),
            ...(access.admin
              ? [
                  ["needs_info", "Request information"],
                  ["reject", "Reject"],
                ]
              : []),
          ] as const
        ).map(([action, label]) => (
          <Button
            key={action}
            variant={action === "reject" ? "destructive" : "outline"}
            disabled={busy || !reason.trim()}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                await act({
                  data: {
                    id: r.id,
                    revision: r.revision,
                    action: action as "approve" | "security_approve" | "needs_info" | "reject",
                    reason,
                  },
                });
                done();
              } catch (e) {
                setError(e instanceof Error ? e.message : "Decision failed.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
