import { useI18n } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { listStaff, type StaffMember } from "@/lib/staff.functions";
import {
  listTeams,
  listTeamSuggestions,
  saveTeam,
  setTeamUsage,
  type Team,
  type TeamSuggestion,
} from "@/lib/teams.functions";
import { useRadarStore } from "@/lib/radar-store";
import {
  SettingRow,
  SettingsActions,
  SettingsCard,
  SettingsSubheading,
  settingsInput,
} from "@/components/manage/settings-ui";

/** R22 admin screen: manage teams and owners, review legacy-text suggestions. */
export function TeamsSection() {
  const { tx, tl } = useI18n();
  const loadTeams = useServerFn(listTeams);
  const loadSuggestions = useServerFn(listTeamSuggestions);
  const loadStaff = useServerFn(listStaff);
  const save = useServerFn(saveTeam);
  const setUsage = useServerFn(setTeamUsage);
  const { items } = useRadarStore();
  const itemName = useMemo(() => new Map(items.map((i) => [i.id, i.name])), [items]);

  const [teams, setTeams] = useState<Team[]>([]);
  const [suggestions, setSuggestions] = useState<TeamSuggestion[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string | null; name: string; owner: string }>({
    id: null,
    name: "",
    owner: "",
  });
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  const refresh = useCallback(async () => {
    try {
      const [t, s] = await Promise.all([loadTeams(), loadSuggestions()]);
      setTeams(t);
      setSuggestions(s);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load teams");
    }
  }, [loadTeams, loadSuggestions]);

  useEffect(() => {
    void refresh();
    loadStaff({ data: { page: 1, pageSize: 100 } })
      .then((p) => setStaff(p.users))
      .catch(() => setStaff([]));
  }, [refresh, loadStaff]);

  const ownerLabel = (id: string | null) =>
    id ? (staff.find((s) => s.userId === id)?.email ?? "Account") : "No owner";

  const submit = async () => {
    setBusy(true);
    try {
      await save({
        data: { id: editing.id, name: editing.name, ownerUserId: editing.owner || null },
      });
      toast.success(editing.id ? tx("Team updated") : tx("Team created"));
      setEditing({ id: null, name: "", owner: "" });
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Unable to save team"));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (s: TeamSuggestion) => {
    setBusy(true);
    try {
      await setUsage({ data: { teamId: s.teamId, itemId: s.itemId, status: "using" } });
      toast.success(
        tx("{teamName} now uses {v}", {
          teamName: s.teamName,
          v: itemName.get(s.itemId) ?? s.itemId,
        }),
      );
      await refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tx("Unable to confirm"));
    } finally {
      setBusy(false);
    }
  };

  const key = (s: TeamSuggestion) => `${s.itemId}:${s.teamId}`;
  const open = suggestions.filter((s) => !dismissed.has(key(s)));
  const nameOk = editing.name.trim().length >= 2 && editing.name.trim().length <= 80;

  return (
    <>
      <SettingsCard
        layout="stack"
        title={tx("Teams")}
        description={<>{tx("Owners can record their own team's usage on each technology.")}</>}
      >
        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
        <form
          className="divide-y divide-border"
          onSubmit={(e) => {
            e.preventDefault();
            if (nameOk) void submit();
          }}
        >
          <SettingsSubheading>{editing.id ? tx("Edit team") : tx("Add a team")}</SettingsSubheading>
          <SettingRow
            label={tx("Team name")}
            hint={tx("Up to 80 characters.")}
            htmlFor="team-name"
            wide
          >
            <Input
              id="team-name"
              value={editing.name}
              maxLength={80}
              onChange={(e) => setEditing({ ...editing, name: e.target.value })}
            />
          </SettingRow>
          <SettingRow
            label={tx("Owner")}
            hint={tx("Can record the team's usage.")}
            htmlFor="team-owner"
            wide
          >
            <select
              id="team-owner"
              className={settingsInput}
              value={editing.owner}
              onChange={(e) => setEditing({ ...editing, owner: e.target.value })}
            >
              <option value="">{tx("No owner")}</option>
              {staff.map((s) => (
                <option key={s.userId} value={s.userId}>
                  {s.email}
                </option>
              ))}
            </select>
          </SettingRow>
          <SettingsActions>
            {editing.id && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing({ id: null, name: "", owner: "" })}
              >
                {tx("Cancel")}
              </Button>
            )}
            <Button type="submit" disabled={!nameOk || busy}>
              {editing.id ? tx("Save team") : tx("Add team")}
            </Button>
          </SettingsActions>
        </form>
        <SettingsSubheading>{tx("All teams")}</SettingsSubheading>
        <ul
          className="divide-y divide-border rounded-lg border border-border px-3"
          aria-label={tx("Teams")}
        >
          {teams.length === 0 && !error && (
            <li className="py-2 text-sm text-muted-foreground">{tx("No teams yet.")}</li>
          )}
          {teams.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1 font-medium text-foreground">{t.name}</span>
              <span className="text-muted-foreground">{tl(ownerLabel(t.ownerUserId))}</span>
              <span className="text-muted-foreground">
                {t.usageCount} {t.usageCount === 1 ? "technology" : "technologies"}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setEditing({ id: t.id, name: t.name, owner: t.ownerUserId ?? "" })}
              >
                {tx("Edit")}
              </Button>
            </li>
          ))}
        </ul>
      </SettingsCard>

      <SettingsCard
        layout="stack"
        title={tx("Usage suggestions")}
        description={
          <>
            {tx(
              "Matches between old free-text notes and team names. Nothing changes until you confirm.",
            )}
          </>
        }
      >
        <ul className="mt-3 divide-y divide-border" aria-label={tx("Usage suggestions")}>
          {open.length === 0 && (
            <li className="py-2 text-sm text-muted-foreground">
              {tx("No suggestions to review.")}
            </li>
          )}
          {open.map((s) => (
            <li key={key(s)} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <span className="min-w-0 flex-1 text-foreground">
                <span className="font-medium">{s.teamName}</span>
                {" → "}
                {itemName.get(s.itemId) ?? s.itemId}
                <span className="text-muted-foreground">
                  {" "}
                  {tx("(note: “")}
                  {s.legacyName}
                  {"”)"}
                </span>
              </span>
              <Button type="button" size="sm" disabled={busy} onClick={() => void confirm(s)}>
                {tx("Confirm as using")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setDismissed(new Set(dismissed).add(key(s)))}
              >
                {tx("Skip")}
              </Button>
            </li>
          ))}
        </ul>
      </SettingsCard>
    </>
  );
}
