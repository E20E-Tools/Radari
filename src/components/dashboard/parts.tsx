import { Link } from "@tanstack/react-router";

export function Kpi({
  label,
  value,
  tone,
  pressed,
  onClick,
  to,
  // Not applied yet: the link always opens the review tab (see CHANGELOG 2026-11-25).
  search: _search,
  hint,
}: {
  label: string;
  value: string | number;
  tone?: "alert" | undefined;
  pressed?: boolean;
  onClick?: () => void;
  to?: "/requests" | "/dashboard/technologies";
  search?: Record<string, unknown>;
  hint?: string;
}) {
  const body = (
    <>
      <span className="block text-xs text-muted-foreground">{label}</span>
      <span
        className={`mt-1 block text-2xl font-semibold tabular-nums ${tone === "alert" ? "text-destructive" : ""}`}
      >
        {value}
      </span>
      {hint && <span className="mt-1 block text-xs text-muted-foreground">{hint}</span>}
    </>
  );
  const base = "block rounded-lg border bg-card p-4 text-start";
  const interactive =
    "transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
  if (onClick)
    return (
      <button
        type="button"
        aria-pressed={pressed}
        onClick={onClick}
        className={`${base} ${interactive} ${pressed ? "border-primary bg-primary/5" : "border-border"}`}
      >
        {body}
      </button>
    );
  if (to)
    return (
      <Link
        to={to}
        search={{ item: "", tab: "review" }}
        className={`${base} ${interactive} border-border`}
      >
        {body}
      </Link>
    );
  return <div className={`${base} border-border`}>{body}</div>;
}

/** "Name — Job title" shows the title on its own muted line. */
export function OwnerCell({ value }: { value: string }) {
  const [name, ...rest] = value.split(" — ");
  return (
    <span className="block min-w-40">
      <span className="block">{name}</span>
      {rest.length > 0 && (
        <span className="block text-xs text-muted-foreground">{rest.join(" — ")}</span>
      )}
    </span>
  );
}

const SECURITY_TONE: Record<string, string> = {
  Approved: "border-success/50 bg-success/10",
  "Pending review": "border-warning/60 bg-warning/10",
  "Not approved": "border-destructive/50 bg-destructive/10",
};

export function SecurityPill({ status }: { status?: string | undefined }) {
  if (!status) return <span className="text-muted-foreground">{"—"}</span>;
  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium text-foreground ${
        SECURITY_TONE[status] ?? "border-border"
      }`}
    >
      {status}
    </span>
  );
}
