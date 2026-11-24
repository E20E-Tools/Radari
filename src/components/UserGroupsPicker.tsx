import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { PermGroup } from "@/hooks/usePermGroups";
import { Button } from "@/components/ui/button";

export function UserGroupsPicker({
  email,
  userId,
  groups,
  selected,
  onSaved,
}: {
  email: string;
  userId: string;
  groups: PermGroup[];
  selected: string[];
  onSaved: (ids: string[]) => void;
}) {
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string[]>(selected);
  const [msg, setMsg] = useState("");
  useEffect(() => setDraft(selected), [selected]);
  const names = groups.filter((g) => selected.includes(g.id)).map((g) => g.name);
  const save = async () => {
    setMsg("");
    const { error } = await supabase.rpc("perm_set_user_groups", { _user: userId, _groups: draft });
    if (error) return setMsg("Could not save groups.");
    onSaved(draft);
    setOpen(false);
  };
  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        <Users className="size-3.5" aria-hidden />
        {names.length ? (
          names.map((n) => (
            <span key={n} className="rounded bg-muted px-1.5 py-0.5 text-foreground">
              {n}
            </span>
          ))
        ) : (
          <span>{tx("No groups")}</span>
        )}
        <Button
          variant="ghost"
          size="sm"
          type="button"
          aria-expanded={open}
          aria-label={tx("Edit groups for {email}", { email })}
          onClick={() => setOpen(!open)}
        >
          {open ? tx("Close") : tx("Edit groups")}
        </Button>
      </div>
      {open && (
        <fieldset className="mt-2 rounded-md border border-border p-2">
          <legend className="px-1 text-xs text-muted-foreground">
            {tx("Groups for {email}", { email })}
          </legend>
          <div className="flex flex-wrap gap-3">
            {groups.map((g) => (
              <label key={g.id} className="flex items-center gap-1.5 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={draft.includes(g.id)}
                  onChange={(e) =>
                    setDraft(e.target.checked ? [...draft, g.id] : draft.filter((x) => x !== g.id))
                  }
                />
                {g.name}
                {g.is_quadrant_group && (
                  <span className="text-xs text-muted-foreground">{tx("(quadrant)")}</span>
                )}
                {g.grants_cyber_approval && (
                  <span className="text-xs text-primary">{tx("(approves Adopt)")}</span>
                )}
              </label>
            ))}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" type="button" onClick={save}>
              {tx("Save groups")}
            </Button>
            <Button size="sm" variant="outline" type="button" onClick={() => setDraft(selected)}>
              {tx("Discard")}
            </Button>
            <span role="status" className="text-xs text-destructive">
              {msg}
            </span>
          </div>
        </fieldset>
      )}
    </div>
  );
}
