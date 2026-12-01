import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { PageHeading } from "@/components/PageHeading";
import { useI18n } from "@/lib/i18n";
import { getCyberWorklist } from "@/lib/cyber-review.functions";

function Block({
  title,
  hint,
  count,
  empty,
  children,
}: {
  title: string;
  hint: string;
  count: number;
  empty: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-card p-4" aria-label={title}>
      <h2 className="flex items-baseline justify-between gap-3 font-semibold">
        <span>{title}</span>
        <span className="text-sm font-normal tabular-nums text-muted-foreground">{count}</span>
      </h2>
      <p className="mt-0.5 text-sm text-muted-foreground">{hint}</p>
      {count ? (
        <ul className="mt-3 divide-y divide-border">{children}</ul>
      ) : (
        <p className="mt-3 text-sm">{empty}</p>
      )}
    </section>
  );
}

const TechLink = ({ id, name }: { id: string | null; name: string }) =>
  id ? (
    <Link
      to="/tech/$itemId"
      params={{ itemId: id }}
      className="font-medium text-primary hover:underline"
    >
      {name || id}
    </Link>
  ) : (
    <span className="font-medium">{name}</span>
  );

/** Cybersecurity approvers' work list: what is waiting for them, in one place. */
export function CyberWorkPage() {
  const { tx, fmtDate } = useI18n();
  const load = useServerFn(getCyberWorklist);
  const q = useQuery({
    queryKey: ["cyber-worklist"],
    queryFn: () => load(),
    staleTime: 30_000,
    retry: false,
  });
  return (
    <div dir="ltr" className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <div>
        <PageHeading>{tx("Cybersecurity work list")}</PageHeading>
        <p className="mt-1 text-muted-foreground">
          {tx(
            "Requests waiting for your clearance, clearances about to expire, and technologies in Adopt due their yearly re-check.",
          )}
        </p>
      </div>
      {q.isError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm"
        >
          {q.error instanceof Error ? q.error.message : tx("Could not load the work list.")}
        </p>
      )}
      {q.isLoading && <p className="text-sm text-muted-foreground">{tx("Loading…")}</p>}
      {q.data && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <Block
            title={tx("Requests to Adopt")}
            hint={tx(
              "Open requests that ask for Adopt. Publishing is blocked until one of you clears them.",
            )}
            count={q.data.pending.length}
            empty={tx("No requests are waiting.")}
          >
            {q.data.pending.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <span className="min-w-0">
                  <Link
                    to="/requests/$requestId"
                    params={{ requestId: r.id }}
                    className="font-medium text-primary hover:underline"
                  >
                    {r.name}
                  </Link>
                  <span className="block text-muted-foreground">
                    {r.kind === "add" ? tx("New technology") : tx("Move")} ·{" "}
                    {tx("submitted {date}", { date: fmtDate(r.created_at) })}
                  </span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.cleared ? "bg-primary/10 text-primary-ink" : "bg-warning/15 text-foreground"}`}
                >
                  {r.cleared ? tx("Cleared") : tx("Needs clearance")}
                </span>
              </li>
            ))}
          </Block>
          <Block
            title={tx("Clearances expiring soon")}
            hint={tx(
              "Unused clearances end 90 days after they were given. These end within 14 days.",
            )}
            count={q.data.expiring.length}
            empty={tx("None expire in the next 14 days.")}
          >
            {q.data.expiring.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                {c.request_id ? (
                  <Link
                    to="/requests/$requestId"
                    params={{ requestId: c.request_id }}
                    className="font-medium text-primary hover:underline"
                  >
                    {c.name}
                  </Link>
                ) : (
                  <TechLink id={c.item_id} name={c.name} />
                )}
                <span className="text-muted-foreground">
                  {tx("ends {date}", { date: fmtDate(c.expires_at) })}
                </span>
              </li>
            ))}
          </Block>
          <Block
            title={tx("Yearly re-check due")}
            hint={tx(
              "Technologies in Adopt whose last security check is over a year old, or never recorded.",
            )}
            count={q.data.due.length}
            empty={tx("Every technology in Adopt was checked within the last year.")}
          >
            {q.data.due.map((d) => (
              <li
                key={d.item_id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <TechLink id={d.item_id} name={d.name} />
                <span className="text-muted-foreground">
                  {d.last_checked_at
                    ? tx("last checked {date}", { date: fmtDate(d.last_checked_at) })
                    : tx("never checked")}
                </span>
              </li>
            ))}
          </Block>
          <Block
            title={tx("Security status not set")}
            hint={tx("Technologies in Adopt or Trial with no cybersecurity status yet.")}
            count={q.data.unset.length}
            empty={tx("Every technology in Adopt or Trial has a security status.")}
          >
            {q.data.unset.map((u) => (
              <li
                key={u.item_id}
                className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"
              >
                <TechLink id={u.item_id} name={u.name} />
                <span className="capitalize text-muted-foreground">{u.ring}</span>
              </li>
            ))}
          </Block>
        </div>
      )}
    </div>
  );
}
