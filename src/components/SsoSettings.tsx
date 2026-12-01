import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { useDraftGuard } from "@/components/manage/unsaved-context";
import { CheckCircle2, Circle, Save, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  MIN_REASON,
  type PendingSecurityReview,
  applySecurityChanges,
  listSecurityReviews,
  protectedPathMissing,
  reasonOk,
  requestSecurityChanges,
  reviewSecurityChanges,
  securityChanges,
  securityErrorMessage,
  settingsVersion,
  weakensSecurity,
} from "@/lib/security-settings-client";
import { useRadarStore } from "@/lib/radar-store";
import { ADMIN_MFA_ANCHOR, signInCards } from "@/lib/sign-in-cards";
import { useAuth } from "@/lib/auth";
import {
  canEnforceSso,
  isSsoSession,
  isValidDomain,
  normalizeDomain,
  parseDomains,
  ssoStatus,
} from "@/lib/auth-access";
import {
  AdvancedSettings,
  SettingRow,
  SettingsActions,
  SettingsCard,
  settingsInput,
} from "@/components/manage/settings-ui";
import { formatDateTime } from "@/lib/format-date";

/**
 * Admin SSO readiness, invite-only domains and admin MFA policy. The SSO cards
 * follow the `sso` feature switch; sign-up domains and admin MFA always render.
 */
export function SsoSettings({ ssoAllowed = true }: { ssoAllowed?: boolean }) {
  const { tx, tl } = useI18n();
  const cards = signInCards(ssoAllowed);
  const { user } = useAuth();
  const { settings, setSettings, refresh } = useRadarStore();
  const current = settings as unknown as Record<string, unknown>;
  const [on, setOn] = useState(!!settings.ssoEnabled);
  const [domain, setDomain] = useState(settings.ssoDomain ?? "");
  const [allowed, setAllowed] = useState((settings.allowedDomains ?? []).join(", "));
  const [enforce, setEnforce] = useState(!!settings.ssoEnforced);
  const [mfa, setMfa] = useState(!!settings.requireAdminMfa);
  const [msg, setMsg] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [legacy, setLegacy] = useState(false);
  const [reviews, setReviews] = useState<PendingSecurityReview[]>([]);
  const loadReviews = async () => {
    const r = await listSecurityReviews();
    if (r.missing) setLegacy(true);
    setReviews(r.rows);
  };
  useEffect(() => {
    void loadReviews();
  }, []);
  // Overview "Fix" links land on the admin MFA control.
  useEffect(() => {
    if (window.location.hash !== `#${ADMIN_MFA_ANCHOR}`) return;
    const el = document.getElementById(ADMIN_MFA_ANCHOR);
    el?.scrollIntoView({ block: "center" });
    document.getElementById("sso-mfa")?.focus({ preventScroll: true });
  }, []);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
      await loadReviews();
    }
  };
  const needsReview =
    !legacy &&
    weakensSecurity(
      current,
      securityChanges(current, {
        ssoEnabled: on,
        ssoDomain: normalizeDomain(domain),
        allowedDomains: parseDomains(allowed),
        ssoEnforced: enforce,
        requireAdminMfa: mfa,
      }),
    );
  // Resynchronize only when the draft is clean: another card saving (or a realtime refresh)
  // must never erase unsaved sign-in edits. A dirty draft keeps its values and is flagged.
  const sourceKey = JSON.stringify([
    !!settings.ssoEnabled,
    settings.ssoDomain ?? "",
    settings.allowedDomains ?? [],
    !!settings.ssoEnforced,
    !!settings.requireAdminMfa,
  ]);
  const [baseKey, setBaseKey] = useState(sourceKey);
  const draftKey = JSON.stringify([
    on,
    normalizeDomain(domain),
    parseDomains(allowed),
    enforce,
    mfa,
  ]);
  const draftDirty = draftKey !== baseKey;
  const resetDraft = () => {
    setOn(!!settings.ssoEnabled);
    setDomain(settings.ssoDomain ?? "");
    setAllowed((settings.allowedDomains ?? []).join(", "));
    setEnforce(!!settings.ssoEnforced);
    setMfa(!!settings.requireAdminMfa);
    setBaseKey(sourceKey);
  };
  useEffect(() => {
    if (sourceKey === baseKey) return;
    if (!draftDirty || draftKey === sourceKey) resetDraft();
  }, [sourceKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const changedElsewhere = draftDirty && sourceKey !== baseKey && draftKey !== sourceKey;
  useDraftGuard("sign-in-security", draftDirty, resetDraft);

  const meta = (user?.app_metadata ?? {}) as { provider?: unknown; providers?: unknown };
  const providers = Array.isArray(meta.providers) ? meta.providers : [];
  const readiness = {
    domainSaved: isValidDomain(settings.ssoDomain ?? ""),
    enabled: !!settings.ssoEnabled,
    realSignIn: isSsoSession(meta.provider, providers),
    breakGlass: providers.includes("email") || meta.provider === "email",
  };
  const status = ssoStatus(readiness);
  const enforceAllowed = canEnforceSso(readiness);

  const save = () => {
    const d = normalizeDomain(domain);
    if (on && !isValidDomain(d)) return setMsg("Enter the company email domain, e.g. company.com");
    if (enforce && !enforceAllowed)
      return setMsg(
        "SSO can't be enforced until a real SSO sign-in succeeds and a password break-glass admin exists.",
      );
    const draft = {
      ssoEnabled: on,
      ssoDomain: d,
      allowedDomains: parseDomains(allowed),
      ssoEnforced: enforce,
      requireAdminMfa: mfa,
    };
    if (legacy) {
      setMsg("Saving…");
      void setSettings({ ...settings, ...draft }).then((ok) => setMsg(ok ? "Saved" : "Not saved"));
      return;
    }
    const changes = securityChanges(current, draft);
    if (!Object.keys(changes).length) return setMsg("Nothing to change");
    if (!reasonOk(reason))
      return setMsg(tx("Enter a reason of at least {MIN_REASON} characters.", { MIN_REASON }));
    void run(async () => {
      const version = await settingsVersion();
      if (!version) return setMsg("Settings changed elsewhere. Reload and try again.");
      const weak = weakensSecurity(current, changes);
      const { error } = weak
        ? await requestSecurityChanges(changes, reason, version)
        : await applySecurityChanges(changes, reason, version);
      if (protectedPathMissing(error)) {
        setLegacy(true);
        return setMsg("Protected path unavailable. Press Save again to use the existing path.");
      }
      if (error) return setMsg(securityErrorMessage(error));
      setReason("");
      setMsg(weak ? "Request sent. Another admin must approve it." : "Saved");
      if (!weak) await refresh();
    });
  };

  const decide = (id: string, approve: boolean) => {
    if (!reasonOk(reason))
      return setMsg(tx("Enter a reason of at least {MIN_REASON} characters.", { MIN_REASON }));
    void run(async () => {
      const { error } = await reviewSecurityChanges(id, approve, reason);
      if (error) return setMsg(securityErrorMessage(error));
      setReason("");
      setMsg(approve ? "Approved. The requester can now apply it." : "Rejected");
    });
  };

  const applyApproved = (r: PendingSecurityReview) => {
    if (!reasonOk(reason))
      return setMsg(tx("Enter a reason of at least {MIN_REASON} characters.", { MIN_REASON }));
    void run(async () => {
      const { error } = await applySecurityChanges(r.changes, reason, r.base_version, r.id);
      if (error) return setMsg(securityErrorMessage(error));
      setReason("");
      setMsg("Approved change applied");
      await refresh();
    });
  };

  const steps: [boolean, string][] = [
    [readiness.domainSaved, "Company domain saved"],
    [readiness.enabled, "SSO button enabled on sign-in"],
    [
      false,
      "Identity provider (SAML) registered in the project backend — done by your technical admin",
    ],
    [readiness.realSignIn, "Real SSO sign-in succeeded (sign in with SSO, then open this page)"],
    [readiness.breakGlass, "Password break-glass admin exists"],
  ];
  const label = {
    off: "Off",
    not_verified: "Not verified — a saved domain is not a configured provider",
    verified: "Verified by a real sign-in",
  }[status];
  const doneCount = steps.filter(([d]) => d).length;
  const dirty =
    on !== !!settings.ssoEnabled ||
    normalizeDomain(domain) !== (settings.ssoDomain ?? "") ||
    parseDomains(allowed).join(",") !== (settings.allowedDomains ?? []).join(",") ||
    enforce !== !!settings.ssoEnforced ||
    mfa !== !!settings.requireAdminMfa;
  const statusTone =
    status === "verified"
      ? "bg-primary/15 text-primary-ink"
      : status === "not_verified"
        ? "bg-destructive/10 text-destructive"
        : "bg-muted text-muted-foreground";

  return (
    <div className="space-y-5">
      {cards.includes("sso") && (
        <SettingsCard
          icon={ShieldCheck}
          title={tx("Single sign-on")}
          description={tx("Staff sign-in through Entra ID or Active Directory.")}
          actions={
            ssoAllowed && (
              <span
                role="status"
                className={`rounded-full px-3 py-1 text-xs font-semibold ${statusTone}`}
              >
                {label}
              </span>
            )
          }
        >
          <SettingRow
            label={tx("Enable single sign-on (SSO)")}
            hint={tx("Shows the SSO button on the sign-in page.")}
            htmlFor="sso-on"
          >
            <Switch
              id="sso-on"
              checked={on}
              onCheckedChange={(v) => {
                setOn(v);
                setMsg("");
              }}
            />
          </SettingRow>
          <SettingRow
            label={tx("Company email domain")}
            hint={tx("Only this domain signs in through SSO.")}
            htmlFor="sso-domain"
            wide
          >
            <input
              id="sso-domain"
              dir="ltr"
              placeholder="company.com"
              maxLength={120}
              value={domain}
              onChange={(e) => {
                setDomain(e.target.value);
                setMsg("");
              }}
              className={settingsInput}
            />
          </SettingRow>
          <SettingRow
            label={tx("Enforce SSO")}
            htmlFor="sso-enforce"
            hint={
              enforceAllowed || enforce
                ? tx('Hides password sign-in; the "Admin recovery" link remains.')
                : tx("Available after a real SSO sign-in and a break-glass admin.")
            }
          >
            <Switch
              id="sso-enforce"
              checked={enforce}
              disabled={!enforceAllowed && !enforce}
              onCheckedChange={(v) => {
                setEnforce(v);
                setMsg("");
              }}
            />
          </SettingRow>
          {cards.includes("readiness") && (
            <div className="pt-3">
              <AdvancedSettings
                label={tx("SSO readiness checklist ({doneCount}/{length})", {
                  doneCount,
                  length: steps.length,
                })}
              >
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${(doneCount / steps.length) * 100}%` }}
                  />
                </div>
                <ul className="mt-3 grid gap-2 text-sm">
                  {steps.map(([done, t]) => (
                    <li
                      key={t}
                      className={`flex items-start gap-2 ${done ? "text-foreground" : "text-muted-foreground"}`}
                    >
                      {done ? (
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                      ) : (
                        <Circle className="mt-0.5 size-4 shrink-0" />
                      )}
                      {tl(t)}
                    </li>
                  ))}
                </ul>
                <details className="mt-3 text-xs text-muted-foreground">
                  <summary className="cursor-pointer font-medium text-foreground">
                    {tx("Required identity-provider settings")}
                  </summary>
                  <ul dir="ltr" className="mt-2 grid list-disc gap-1 ps-5">
                    <li>{tx("Protocol: SAML 2.0 (Azure AD / Entra ID, Okta, ADFS)")}</li>
                    <li>
                      {tx("Return URL after sign-in:")}{" "}
                      <code className="rounded bg-muted px-1">
                        {typeof window !== "undefined" ? window.location.origin : ""}/auth
                      </code>
                    </li>
                    <li>
                      {tx(
                        "NameID / email attribute: user email; domain must equal the company domain",
                      )}
                    </li>
                    <li>
                      {tx("Send your IdP metadata URL to your technical admin to register it")}
                    </li>
                    <li>
                      {tx(
                        "Recovery: keep one admin with a password; full lockout is fixed with the server-only admin recovery procedure",
                      )}
                    </li>
                  </ul>
                </details>
              </AdvancedSettings>
            </div>
          )}
        </SettingsCard>
      )}

      <SettingsCard title={tx("Sign-up access")} description={tx("Who may create an account.")}>
        <SettingRow
          label={tx("Allowed email domains")}
          hint={tx("Comma separated. Empty = anyone may sign up.")}
          htmlFor="signup-domains"
          wide
        >
          <input
            id="signup-domains"
            dir="ltr"
            placeholder={tx("company.com, hr.company.com")}
            maxLength={600}
            value={allowed}
            onChange={(e) => {
              setAllowed(e.target.value);
              setMsg("");
            }}
            className={settingsInput}
          />
          {parseDomains(allowed).length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5" dir="ltr">
              {parseDomains(allowed).map((d) => (
                <span key={d} className="rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">
                  {d}
                </span>
              ))}
            </div>
          )}
        </SettingRow>
      </SettingsCard>

      <div id={ADMIN_MFA_ANCHOR} className="scroll-mt-24">
        <SettingsCard
          title={tx("Admin security")}
          description={tx("How admin accounts are protected.")}
        >
          <SettingRow
            label={tx("Two-step verification for admins")}
            hint={tx("Requires an authenticator app at sign-in.")}
            htmlFor="sso-mfa"
          >
            <Switch
              id="sso-mfa"
              checked={mfa}
              onCheckedChange={(v) => {
                setMfa(v);
                setMsg("");
              }}
            />
          </SettingRow>
        </SettingsCard>
      </div>

      <SettingsCard
        title={tx("Save changes")}
        description={tx(
          "Every change is recorded in the audit log. Changes that weaken security go to another admin for approval.",
        )}
      >
        <SettingRow
          label={tx("Reason for this change")}
          hint={tx("Required, at least {MIN_REASON} characters.", { MIN_REASON })}
          htmlFor="sec-reason"
          wide
        >
          <Textarea
            id="sec-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            maxLength={500}
          />
        </SettingRow>
        <SettingsActions>
          <span role="status" className="me-auto text-sm text-muted-foreground">
            {msg ||
              (changedElsewhere
                ? tx(
                    "Unsaved changes — these settings were also changed elsewhere; review before saving.",
                  )
                : dirty
                  ? tx("Unsaved changes")
                  : "")}
          </span>
          <Button type="button" onClick={save} disabled={!dirty || busy}>
            <Save />
            {needsReview ? tx("Request approval") : tx("Save")}
          </Button>
        </SettingsActions>
        {legacy && (
          <p className="pt-2 text-xs text-muted-foreground">
            {tx(
              "The protected approval path is not installed on this backend yet; saves use the existing path.",
            )}
          </p>
        )}
      </SettingsCard>

      {reviews.length > 0 && (
        <SettingsCard
          layout="stack"
          title={tx("Security change requests")}
          description={tx("Changes waiting for another admin.")}
        >
          <ul className="space-y-2">
            {reviews.map((r) => (
              <li key={r.id} className="rounded-md border border-border p-3 text-sm">
                <p className="text-foreground">
                  {Object.entries(r.changes)
                    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
                    .join(", ")}
                </p>
                <p className="text-xs text-muted-foreground">
                  {tx("{v} · {status} · reason:", {
                    v: r.mine ? tx("Your request") : tx("Requested by another admin"),
                    status: r.status,
                  })}{" "}
                  {tx("{reason} · expires {v}", {
                    reason: r.reason,
                    v: formatDateTime(r.expires_at),
                  })}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {!r.mine && r.status === "pending" && (
                    <>
                      <Button
                        size="sm"
                        type="button"
                        disabled={busy}
                        onClick={() => decide(r.id, true)}
                      >
                        {tx("Approve")}
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        type="button"
                        disabled={busy}
                        onClick={() => decide(r.id, false)}
                      >
                        {tx("Reject")}
                      </Button>
                    </>
                  )}
                  {r.mine && r.status === "approved" && (
                    <Button
                      size="sm"
                      type="button"
                      disabled={busy}
                      onClick={() => applyApproved(r)}
                    >
                      {tx("Apply approved change")}
                    </Button>
                  )}
                  {r.mine && r.status === "pending" && (
                    <span className="text-xs text-muted-foreground">
                      {tx("Waiting for another admin")}
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            {tx("Approving or rejecting uses the reason field above.")}
          </p>
        </SettingsCard>
      )}
    </div>
  );
}
