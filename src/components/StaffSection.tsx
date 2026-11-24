import { useConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { MoreHorizontal, ShieldCheck, UserPlus } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useServerFn } from "@tanstack/react-start";
import {
  listStaff,
  setStaffRole,
  createStaffUser,
  updateStaffAccount,
  type StaffMember,
  type StaffRole,
} from "@/lib/staff.functions";
import { useI18n } from "@/lib/i18n";
import { pageCount, roleErrorText, type RoleError } from "@/lib/roles";
import { useAuth } from "@/lib/auth";
import { UserGroupsPicker } from "@/components/UserGroupsPicker";
import { useMemberships, usePermGroups } from "@/hooks/usePermGroups";
import { SettingRow, SettingsCard, SettingsToolbar } from "@/components/manage/settings-ui";
import { EffectiveAccessButton } from "@/components/permissions/EffectiveAccess";
import { supabase } from "@/integrations/supabase/client";
import { deleteConfirmed, strongPassword } from "@/lib/password-gen";
import { passwordProblem } from "@/lib/password-policy";

const field =
  "rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring";

export function StaffSection() {
  const { confirm, confirmationDialog } = useConfirmDialog();
  const { tx, tl } = useI18n();
  const { user, refreshRole } = useAuth();
  const list = useServerFn(listStaff);
  const setRole = useServerFn(setStaffRole);
  const create = useServerFn(createStaffUser);
  const updateAcc = useServerFn(updateStaffAccount);
  const account = async (
    s: StaffMember,
    action: "email" | "password" | "suspend" | "reactivate" | "delete",
  ) => {
    setMsg("");
    let value = "";
    if (action === "email") {
      value = window.prompt(tx("New email for {email}", { email: s.email }), s.email)?.trim() ?? "";
      if (!value || value === s.email) return;
    } else if (action === "password") {
      value =
        window.prompt(
          tx(
            "New password for {email} (min 12 characters, not a common password). A strong password is suggested — copy it before saving. Saving signs them out everywhere.",
            { email: s.email },
          ),
          strongPassword(),
        ) ?? "";
      if (!value) return;
      const weak = passwordProblem(value);
      if (weak) return setMsg(weak);
    } else if (action === "delete") {
      const typed = window.prompt(
        tx(
          "Delete {email} permanently? Their sign-in, role, group memberships and direct grants are removed; audit history is kept. Type the email to confirm.",
          { email: s.email },
        ),
      );
      if (typed === null) return;
      if (!deleteConfirmed(typed, s.email))
        return setMsg("The email didn't match, so the account was not deleted.");
    } else if (
      !(await confirm(
        action === "suspend"
          ? tx(
              "Suspend {email}? They will lose sign-in and private-service access until reactivated. Cancel keeps the account unchanged.",
              { email: s.email },
            )
          : tx(
              "Reactivate {email}? They can sign in again with their current role. Cancel keeps them suspended.",
              { email: s.email },
            ),
      ))
    )
      return;
    const res = await updateAcc({
      data: (action === "email" || action === "password"
        ? { userId: s.userId, action, value }
        : { userId: s.userId, action }) as never,
    }).catch(() => ({ ok: false, error: "invalid" }));
    if (!res.ok)
      return setMsg(
        res.error === "self"
          ? "You can't suspend or delete your own account."
          : res.error === "admin_target"
            ? "Change this admin to another role before deleting the account."
            : errMsg(res.error),
      );
    setMsg(
      "pending" in res && res.pending
        ? "This is an admin account: the change was sent to another admin for approval."
        : "Saved",
    );
    load();
  };
  const [nEmail, setNEmail] = useState("");
  const [nPass, setNPass] = useState("");
  const [nRole, setNRole] = useState<StaffRole>("viewer");
  const [nMsg, setNMsg] = useState("");
  const [nGroups, setNGroups] = useState<string[]>([]);
  const [groupFilter, setGroupFilter] = useState("");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const groups = usePermGroups();
  const [memberships, setMemberships] = useMemberships(staff.map((x) => x.userId));
  const [email, setEmail] = useState("");
  const [role, setRoleSel] = useState<StaffRole>("editor");
  const [msg, setMsg] = useState("");

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const PAGE = 20;
  const errMsg = (e?: string) =>
    e && e in roleErrorText ? roleErrorText[e as RoleError] : (e ?? "");
  const load = useCallback(
    () =>
      list({ data: { search, page, pageSize: PAGE } })
        .then((r) => {
          setStaff(r.users);
          setTotal(r.total);
        })
        .catch(() => {
          setStaff([]);
          setTotal(0);
        }),
    [search, page, list],
  );
  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const apply = async (mail: string, r: StaffRole, confirmEn?: string, userId?: string) => {
    if (confirmEn && !(await confirm(confirmEn ?? ""))) return;
    setMsg("");
    const res = await setRole({ data: { email: mail.trim(), role: r } });
    if (!res.ok) {
      setMsg(
        res.error === "not_found"
          ? "No account with this email. Ask them to sign up on the sign-in page first."
          : errMsg(res.error),
      );
      return;
    }
    setEmail("");
    if (userId && userId === user?.id) refreshRole();
    load();
  };

  const groupNames = Object.fromEntries(groups.map((g) => [g.id, g.name]));
  const roleLabel = (r: string) =>
    r === "admin" ? "Full" : r === "editor" ? "Modify" : "Read only";

  const addLocal = async () => {
    setNMsg("");
    const weak = passwordProblem(nPass);
    if (weak) return setNMsg(weak);
    const res = await create({
      data: { email: nEmail.trim(), password: nPass, role: nRole },
    }).catch((e) => ({ ok: false, error: String(e.message ?? e) }));
    if (!res.ok)
      return setNMsg(
        res.error === "exists"
          ? tx("An account with this email already exists — change its access in the list.")
          : errMsg(res.error),
      );
    let groupNote = "";
    if (nGroups.length && "userId" in res && res.userId) {
      const { error } = await supabase.rpc("perm_set_user_groups", {
        _user: res.userId as string,
        _groups: nGroups,
      });
      groupNote = error ? " Groups could not be saved — set them in the list." : "";
    }
    setNEmail("");
    setNPass("");
    setNGroups([]);
    setNMsg(tx("Account created — they can sign in now.{groupNote}", { groupNote }));
    load();
  };

  return (
    <div className="space-y-5">
      {confirmationDialog}
      <SettingsCard
        layout="stack"
        title={tx("People with access")}
        description={tx(
          "Pick a role with one click; groups decide which sections they can edit. More holds email, password, suspend and delete. Password changes sign the person out everywhere.",
        )}
      >
        <SettingsToolbar label={tx("Account tools")}>
          <input
            type="search"
            className={`${field} min-w-52 flex-1`}
            placeholder={tx("Search by email…")}
            value={search}
            aria-label={tx("Search accounts by email")}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <select
            className={field}
            value={groupFilter}
            aria-label={tx("Filter by group")}
            onChange={(e) => setGroupFilter(e.target.value)}
          >
            <option value="">{tx("All groups")}</option>
            <option value="__none">{tx("No group")}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted-foreground">
            {total} · {page}/{pageCount(total, PAGE)}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
            type="button"
          >
            {tx("Prev")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pageCount(total, PAGE)}
            onClick={() => setPage(page + 1)}
            type="button"
          >
            {tx("Next")}
          </Button>
        </SettingsToolbar>
        <ul className="divide-y divide-border rounded-md border border-border">
          {staff
            .filter((s) =>
              !groupFilter
                ? true
                : groupFilter === "__none"
                  ? !(memberships[s.userId] ?? []).length
                  : (memberships[s.userId] ?? []).includes(groupFilter),
            )
            .map((s) => (
              <li key={s.userId} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 truncate text-foreground">
                  {s.email}
                  {s.role === "admin" && (
                    <ShieldCheck className="ms-1.5 inline size-4 text-primary" />
                  )}
                  {s.suspended && (
                    <span className="ms-2 rounded bg-destructive/15 px-1.5 py-0.5 text-xs text-destructive">
                      {tx("Suspended")}
                    </span>
                  )}
                </span>
                <span className="flex flex-wrap items-center gap-2">
                  <span
                    role="group"
                    aria-label={tx("Role for {email}", { email: s.email })}
                    className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5"
                  >
                    {(
                      [
                        [
                          "admin",
                          tx("Full"),
                          tx(
                            "Give {email} Full (admin) access? They can manage technologies, accounts and settings. Cancel keeps their current role.",
                            { email: s.email },
                          ),
                        ],
                        [
                          "editor",
                          tx("Modify"),
                          tx(
                            "Change {email} to Modify (editor)? They can add and edit technologies, but cannot manage accounts or admin settings. Cancel keeps their current role.",
                            { email: s.email },
                          ),
                        ],
                        [
                          "viewer",
                          tx("Read only"),
                          tx(
                            "Set {email} to Read only? Technology-editing and administration access will be removed. Cancel keeps their current role.",
                            { email: s.email },
                          ),
                        ],
                      ] as const
                    ).map(([r, label, question]) => (
                      <button
                        key={r}
                        type="button"
                        aria-pressed={s.role === r}
                        disabled={s.role === r}
                        title={
                          s.role === r
                            ? tx("Current role")
                            : tx("Change role to {role}", { role: label })
                        }
                        onClick={() => void apply(s.email, r, question, s.userId)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          s.role === r
                            ? "bg-background text-foreground shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </span>
                  <EffectiveAccessButton
                    userId={s.userId}
                    email={s.email}
                    role={roleLabel(s.role)}
                    groupIds={memberships[s.userId] ?? []}
                    groupNames={groupNames}
                  />
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={tx("More actions for {email}", { email: s.email })}
                      >
                        <MoreHorizontal className="size-4" /> {tx("More")}
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => account(s, "email")}>
                        {tx("Change email")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => account(s, "password")}>
                        {tx("Set password")}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className={s.suspended ? "" : "text-destructive focus:text-destructive"}
                        onSelect={() => account(s, s.suspended ? "reactivate" : "suspend")}
                      >
                        {s.suspended ? tx("Reactivate") : tx("Suspend")}
                      </DropdownMenuItem>
                      {s.role !== "admin" && s.userId !== user?.id && (
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() => account(s, "delete")}
                        >
                          {tx("Delete account")}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </span>
                <UserGroupsPicker
                  email={s.email}
                  userId={s.userId}
                  groups={groups}
                  selected={memberships[s.userId] ?? []}
                  onSaved={(ids) => setMemberships((m) => ({ ...m, [s.userId]: ids }))}
                />
              </li>
            ))}
        </ul>
      </SettingsCard>
      <SettingsCard
        title={tx("Add people")}
        description={tx(
          "Full: manages everything. Modify: adds, edits and positions technologies. Read only: can open Settings but not change anything.",
        )}
      >
        <SettingRow
          label={tx("Create a local account")}
          hint={tx("Email and password, with the role you choose.")}
          wide
        >
          <div className="flex flex-wrap gap-2">
            <input
              type="email"
              className={`${field} min-w-52 flex-1`}
              placeholder="name@company.com"
              value={nEmail}
              aria-label={tx("New account email")}
              onChange={(e) => setNEmail(e.target.value)}
            />
            <input
              type="text"
              autoComplete="new-password"
              className={`${field} min-w-40 font-mono`}
              placeholder={tx("Password")}
              value={nPass}
              aria-label={tx("New account password")}
              onChange={(e) => setNPass(e.target.value)}
            />
            <select
              className={field}
              value={nRole}
              aria-label={tx("New account role")}
              onChange={(e) => setNRole(e.target.value as StaffRole)}
            >
              <option value="admin">{tl(roleLabel("admin"))}</option>
              <option value="editor">{tl(roleLabel("editor"))}</option>
              <option value="viewer">{tl(roleLabel("viewer"))}</option>
            </select>
            <Button
              variant="outline"
              size="default"
              type="button"
              onClick={() => setNPass(strongPassword())}
            >
              {tx("Generate")}
            </Button>
            <Button
              variant="default"
              size="default"
              onClick={() => nEmail && addLocal()}
              type="button"
            >
              <UserPlus className="size-4" /> {tx("Create")}
            </Button>
          </div>
          {groups.length > 0 && (
            <fieldset className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <legend className="mb-1 text-xs text-muted-foreground">
                {tx("Initial groups (optional)")}
              </legend>
              {groups.map((g) => (
                <label key={g.id} className="inline-flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={nGroups.includes(g.id)}
                    onChange={(e) =>
                      setNGroups((v) =>
                        e.target.checked ? [...v, g.id] : v.filter((x) => x !== g.id),
                      )
                    }
                  />
                  {g.name}
                </label>
              ))}
            </fieldset>
          )}
          <p
            role="status"
            aria-atomic="true"
            className="mt-1 text-sm text-muted-foreground empty:hidden"
          >
            {nMsg}
          </p>
        </SettingRow>
        <SettingRow
          label={tx("Give access to an existing account")}
          hint={tx("The person has already signed in once.")}
          wide
        >
          <div className="flex flex-wrap gap-2">
            <input
              type="email"
              className={`${field} min-w-60 flex-1`}
              placeholder="name@company.com"
              value={email}
              aria-label={tx("Existing account email")}
              onChange={(e) => setEmail(e.target.value)}
            />
            <select
              className={field}
              value={role}
              aria-label={tx("Role to assign")}
              onChange={(e) => setRoleSel(e.target.value as StaffRole)}
            >
              <option value="viewer">{tl(roleLabel("viewer"))}</option>
              <option value="editor">{tl(roleLabel("editor"))}</option>
              <option value="admin">{tl(roleLabel("admin"))}</option>
            </select>
            <Button
              variant="outline"
              size="sm"
              onClick={() => email && apply(email, role)}
              type="button"
            >
              <UserPlus className="size-4" /> {tx("Add")}
            </Button>
          </div>
          {msg && (
            <p role="status" className="mt-1 text-sm text-muted-foreground">
              {msg}
            </p>
          )}
        </SettingRow>
      </SettingsCard>
    </div>
  );
}
