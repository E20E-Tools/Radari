import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Users } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { listItemTeams, type ItemTeam } from "@/lib/teams.functions";
import { USAGE_LABEL } from "@/lib/teams";
import { useI18n } from "@/lib/i18n";

/** R22 "Used by": structured team chips for signed-in users, plus the old
 *  free-text note shown read-only as a legacy note. */
export function ItemTeams({
  itemId,
  legacyNote,
}: {
  itemId: string;
  legacyNote?: string | undefined;
}) {
  const { user } = useAuth();
  const { tx, tl } = useI18n();
  const load = useServerFn(listItemTeams);
  const [teams, setTeams] = useState<ItemTeam[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let live = true;
    load({ data: { itemId } })
      .then((t) => live && setTeams(t))
      .catch(
        (e: unknown) => live && setError(e instanceof Error ? e.message : "Unable to load teams"),
      );
    return () => {
      live = false;
    };
  }, [user, itemId, load]);

  const note = legacyNote?.trim();
  if (!user && !note) return null;

  return (
    <section
      aria-labelledby="used-by-heading"
      className="rounded-xl border border-border bg-card p-4"
    >
      <h2
        id="used-by-heading"
        className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-muted-foreground"
      >
        <Users className="h-3.5 w-3.5" aria-hidden /> {tx("Used by")}
      </h2>
      {user ? (
        error ? (
          <p className="mt-2 text-sm text-muted-foreground">{tl(error)}</p>
        ) : teams === null ? (
          <p className="mt-2 text-sm text-muted-foreground">{tx("Loading…")}</p>
        ) : teams.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {tx("No team has recorded usage yet.")}
          </p>
        ) : (
          <ul className="mt-2 flex flex-wrap gap-2" aria-label={tx("Teams using this technology")}>
            {teams.map((t) => (
              <li
                key={t.teamId}
                className="rounded-full border border-border bg-secondary px-3 py-1 text-xs text-secondary-foreground"
              >
                <span className="font-medium">{t.teamName}</span>
                <span className="text-muted-foreground">
                  {" · "}
                  {tx("{status} since {date}", {
                    status: tl(USAGE_LABEL[t.status]),
                    date: t.since,
                  })}
                </span>
              </li>
            ))}
          </ul>
        )
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          {tx("Sign in to see which teams use this.")}
        </p>
      )}
      {note && (
        <p className="mt-3 text-xs text-muted-foreground">
          <span className="font-semibold">{tx("Legacy note:")} </span>
          {note}
        </p>
      )}
    </section>
  );
}
