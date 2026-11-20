import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { RequestAiAdvice } from "@/components/RequestAiAdvice";
import { GUIDANCE_GROUPS } from "@/lib/item-guidance";
import { FIELD_LIMITS } from "@/lib/item-field-rules";
import { RINGS, type RadarItem } from "@/lib/radar-types";
import { useRadarStore } from "@/lib/radar-store";
import { saveRequestWorkspaceDraft } from "@/lib/request-workspace.functions";
import { workspaceDraftSchema, type RequestAccess } from "@/lib/request-workspace";
import type { TechnologyRequest } from "@/lib/technology-requests";
const field =
  "mt-1 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground";
export function RequestTechnologyForm({
  access,
  request,
  initialItem = "",
  initialName = "",
  done,
}: {
  access: RequestAccess;
  request?: TechnologyRequest;
  initialItem?: string;
  initialName?: string;
  done: () => void;
}) {
  const { items, categories } = useRadarStore();
  const payload = request?.payload as TechnologyRequest["payload"] & { item?: RadarItem };
  const original = items.find((i) => i.id === (request?.item_id ?? initialItem));
  const [itemId, setItemId] = useState(request?.item_id ?? initialItem);
  const [item, setItem] = useState<RadarItem>(
    payload?.item ??
      original ?? {
        id: "request-draft",
        name: initialName,
        quadrant: access.quadrants[0] ?? "",
        ring: "assess",
        status: "new",
        tags: [],
        history: [],
        description: "",
        rationale: "",
        license: "Opensource",
        securityStatus: "",
      },
  );
  const [name, setName] = useState(payload?.requesterName ?? "");
  const [opportunities, setOpportunities] = useState(payload?.opportunities ?? "");
  const [reason, setReason] = useState(payload?.reason ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = useServerFn(saveRequestWorkspaceDraft);
  const set = (key: keyof RadarItem, value: string) => setItem({ ...item, [key]: value });
  const baseline = items.find((i) => i.id === itemId);
  return (
    <form
      className="space-y-5 py-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setError("");
        const parsed = workspaceDraftSchema.safeParse({
          id: request?.id,
          revision: request?.revision,
          itemId: itemId || null,
          item,
          requesterName: name,
          opportunities,
          reason,
        });
        if (!parsed.success) {
          setError(parsed.error.issues.map((i) => i.message).join("\n"));
          return;
        }
        setBusy(true);
        try {
          await save({ data: parsed.data });
          done();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Request could not be saved.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <fieldset disabled={busy} className="space-y-5">
        <label className="block text-sm">
          Technology
          <select
            aria-label="Technology"
            className={field}
            disabled={!!request}
            value={itemId}
            onChange={(e) => {
              setItemId(e.target.value);
              const i = items.find((i) => i.id === e.target.value);
              if (i) setItem({ ...i });
              else setItem({ ...item, id: "request-draft", name: "", securityStatus: "" });
            }}
          >
            <option value="">New technology</option>
            {items
              .filter((i) => access.editableItems.includes(i.id))
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
          </select>
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm">
            Technology name
            <input
              required
              className={field}
              maxLength={120}
              value={item.name}
              onChange={(e) => set("name", e.target.value)}
            />
          </label>
          <label className="text-sm">
            Requester name
            <input
              required
              className={field}
              maxLength={150}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="text-sm">
            Radar department
            <select
              aria-label="Radar department"
              className={field}
              value={item.quadrant}
              onChange={(e) => set("quadrant", e.target.value)}
            >
              {categories
                .filter((c) => access.quadrants.includes(c.id) || c.id === baseline?.quadrant)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <label className="text-sm">
            Proposed ring
            <select
              aria-label="Proposed ring"
              className={field}
              value={item.ring}
              onChange={(e) => set("ring", e.target.value)}
            >
              {RINGS.map((r) => (
                <option key={r} value={r}>
                  {r.charAt(0).toUpperCase() + r.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Fixed label
            <input
              className={field}
              maxLength={60}
              value={item.badge ?? ""}
              onChange={(e) => set("badge", e.target.value)}
            />
          </label>
          <label className="text-sm">
            Tags
            <input
              className={field}
              value={item.tags.join(", ")}
              onChange={(e) =>
                setItem({
                  ...item,
                  tags: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            />
          </label>
          {(["description", "rationale"] as const).map((key) => (
            <label className="text-sm sm:col-span-2" key={key}>
              {key === "description" ? "Description" : "Rationale"}
              <textarea
                aria-label={key === "description" ? "Description" : "Rationale"}
                required={key === "description"}
                rows={3}
                className={field}
                maxLength={FIELD_LIMITS[key]}
                value={item[key]}
                onChange={(e) => set(key, e.target.value)}
              />
            </label>
          ))}
        </div>
        {GUIDANCE_GROUPS.map((group) => (
          <section className="space-y-3 border-t border-border pt-4" key={group.title}>
            <h3 className="font-semibold">{group.title}</h3>
            <div className="grid gap-4 sm:grid-cols-2">
              {group.fields.map((f) => (
                <label
                  className={`text-sm ${f.kind === "long" ? "sm:col-span-2" : ""}`}
                  key={f.key}
                >
                  {f.label}
                  {f.key === "license" ? (
                    <select
                      required
                      aria-label={f.label}
                      className={field}
                      value={item.license ?? ""}
                      onChange={(e) => set("license", e.target.value)}
                    >
                      <option value="" disabled>
                        Choose license
                      </option>
                      <option>Commercial</option>
                      <option>Opensource</option>
                    </select>
                  ) : f.kind === "security" ? (
                    <input
                      aria-label={f.label}
                      className={field}
                      disabled
                      value={item.securityStatus ?? "Pending review"}
                    />
                  ) : f.kind === "long" ? (
                    <textarea
                      aria-label={f.label}
                      className={field}
                      rows={2}
                      maxLength={FIELD_LIMITS[f.key]}
                      value={item[f.key] ?? ""}
                      onChange={(e) => set(f.key, e.target.value)}
                    />
                  ) : (
                    <input
                      aria-label={f.label}
                      className={field}
                      type={f.kind === "date" ? "date" : f.kind === "url" ? "url" : "text"}
                      maxLength={FIELD_LIMITS[f.key]}
                      value={item[f.key] ?? ""}
                      onChange={(e) => set(f.key, e.target.value)}
                    />
                  )}
                </label>
              ))}
            </div>
          </section>
        ))}
        <label className="block text-sm">
          Strategy Objective (optional)
          <textarea
            aria-label="Strategy Objective"
            rows={3}
            className={field}
            maxLength={2000}
            value={item.strategyObjective ?? ""}
            onChange={(e) => set("strategyObjective", e.target.value)}
          />
        </label>
        <label className="block text-sm">
          Company use opportunities
          <textarea
            aria-label="Company use opportunities"
            required
            rows={3}
            className={field}
            maxLength={5000}
            value={opportunities}
            onChange={(e) => setOpportunities(e.target.value)}
          />
        </label>
        <label className="block text-sm">
          {baseline && baseline.ring !== item.ring
            ? "Reason for ring move"
            : "Request justification"}
          <textarea
            aria-label={
              baseline && baseline.ring !== item.ring
                ? "Reason for ring move"
                : "Request justification"
            }
            required
            rows={3}
            className={field}
            minLength={3}
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
        <RequestAiAdvice
          draft={{
            kind: itemId ? "move" : "add",
            name: item.name,
            quadrant: item.quadrant,
            ring: item.ring,
            fromRing: baseline?.ring ?? "",
            description: item.description,
            opportunities,
            reason,
          }}
        />
      </fieldset>
      {error && (
        <p role="alert" className="whitespace-pre-line text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button disabled={busy}>
          {busy ? "Saving…" : request ? "Save changes & resubmit" : "Submit for review"}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={done}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
