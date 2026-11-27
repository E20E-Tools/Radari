# Security — agent rules

## root-14

- Roles in `user_roles`; last-admin guard; signup viewer; service bootstrap. R03 disabled: one-shot token-bound dispatch; dispatched failures/holds cannot retry. No delete compensation; uncertain Auth needs operator review.

## root-16

- Admin-only server fns use `admin-guard.ts` (`is_active_admin`, then a live-session check with Supabase Auth via `admin-session.ts`, + audited denial), never `has_role('admin')` (guard test). Why: the middleware's local token check cannot see a revoked session, so admin actions must not wait for token expiry. Definer functions keep `pg_temp` last in search_path (DB test).

## root-17

- `admin_activity` is append-only, written by triggers/definer functions or service-role `audit_record`.

## root-18

- Sign-in: `auth-access.ts`; SSO needs break-glass. R04 isolated: first-confirmation receipts; no role backfill.

## root-24

- Access grants: `perm_*` writes only via audited admin `perm_*` functions; `can_edit_quadrant` → `perm_can_quadrant` (direct>group>role; none wins); `editor_quadrants` legacy-only. Page gates hide only on explicit none. Server: `perm_require_service`+triggers. Service grants restrict only, never raise above role/feature audience (owner decision 2026-11-24). Services a feature switch doesn't cover use `requireService` (features.functions.ts); committee writes map ops via `govOpService` (lib/gov.ts). Admin-only services (`manage.*`, `requests.review`) need no extra check: admins are never denied.

## root-27

- R11: role checks answer only about the caller unless admin/internal (`r11_may_inspect`); team owners admin-only (`team_owners_admin`).

## root-36

- CSP: request nonce from Start context enters router before SSR; scripts require nonces, HTML no-store, no inline error handlers; only /embed allows framing.

## root-42

- Rate limits: `api_rate_hit`, hashed keys: reads fail open, anon writes/Git auth closed; signed-in per account; none in memory. `logger.ts` masks secrets/emails.

## root-48

- Credentials: admin-set passwords (audited, revokes sessions); admin emails 24h/third-admin; no stored passwords; non-admin deletes. Legacy absent/disabled only; errors closed; reconciliation: lib/AGENTS.

## root-52

- Recovery: fail-closed `recovery_attempt_hit` + `recovery_admin_eligible` in `recovery-flow.ts`.

## root-55

- Monitoring: errors only via `error-monitoring.ts` redaction/fingerprint → service-only `ops_error_record`; health via `health-checks.server.ts` (own DB/auth probes, passive real outcomes, never live email/webhook/AI); admins + `security_viewers` read, admin-only status/config; history append-only, 30-day prune dry-run by default; in-app `ops_alert` only; no external error sink.

## lib-01

- IP parsing/SSRF classification only via `ip-address.ts` (strict parser, `isGlobalAddress`, /64 keys); inbound checks documented in docs/OUTBOUND-HTTP.md.

## lib-02

- Outbound HTTP uses `http-guard.ts` (end-to-end deadlines, capped reads, `sseData` limits, runtime JSON schema checks); never call raw `fetch` without a deadline. Workers cannot pin DNS, so host allowlists stay the SSRF control (see docs/OUTBOUND-HTTP.md).

## lib-05

- Security audit (`/security`): reads only via definer `security_events_search`/`security_summary` over existing sources + append-only `security_events`; server writes via `security-events.server.ts` (hashed network keys, scrubbed details). Coverage in docs/SECURITY-AUDIT.md.

## lib-15

- Sign-in & security: only the SSO cards follow the `sso` switch (`sign-in-cards.ts`); admin MFA and sign-up domains always render and use the same protected save path.

## lib-24

- Credential service reconciliation: independent review, terminal Auth/no sessions; holds fence dispatch, mail held.
