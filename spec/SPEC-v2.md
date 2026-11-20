# Spec: Tech Radar — V2 (standalone edition)

Status: proposed — awaiting owner approval (2026-11-20)
Index of modules: [capability-map.md](capability-map.md)

## Objective

Produce a new, independent edition of E20E Tech Radar that keeps every capability of the current
site, runs on the owner's PC and on Vercel, and is better organised, more polished and smarter.

Users are unchanged: guests, viewers, editors (technology owners), committee members, admins.

What success looks like for the owner:

1. He opens `http://localhost:8080` on his PC and sees the same radar home page, with real data.
2. Everything he can do on `radar.e20e.tools` he can do in V2.
3. The assistant answers "who owns X, when was it last approved, when was it last updated, when is
   the next review" directly in the chat.
4. Pages are easier to find; a technology's key facts are visible at a glance.
5. One approval later, the same build is live on a Vercel URL.

Confirmed by the owner (2026-11-20): fork of the current code, not a rewrite; live site and its
database untouched; English only; same overall look and same home page, with new organisation
proposals welcome; assistant upgrade is part of V2; new Supabase project; local run in
`Documents\tech-radar-v2`.

## Tech Stack

- TanStack Start 1.168 (React 19, SSR), Vite 8, Nitro 3 beta, Tailwind CSS 4, Radix UI, TypeScript 5.8 strict
- Supabase (PostgreSQL 17, Auth, Storage, Realtime, PostgREST); schema in `drizzle/migrations`
- Bun 1.4 (install, tests), Node 22 (runtime)
- Hosting: Vercel (Node functions, region next to the database), local Node server

## Commands

```
Install:    bun install
Dev:        bun run dev            # http://localhost:8080
Build:      bun run build          # Node server locally, Vercel output on Vercel
Start:      bun run start          # serves the Node build
Typecheck:  bun run typecheck
Lint:       bun run lint
Unit tests: bun run test:unit      # 1640 tests, no network
Full gate:  bun run ci
```

## Project Structure

```
src/routes         → pages and /api routes (file-based)
src/components     → UI (radar, item-detail, manage, committee, …)
src/lib            → domain logic, server functions (*.functions.ts), server-only code (*.server.ts)
src/integrations   → Supabase clients and generated types
drizzle/migrations → database schema, applied in order
scripts, e2e       → tooling and browser acceptance scripts
docs               → operations, security and agent rules (docs/agents/*)
spec               → this spec, the capability map, module specs
```

## Code Style

Existing conventions stay: strict TypeScript, Prettier, server reads through the caller's own
Supabase client (row-level security decides), typed RPC helper, no `any`, no suppressions.

```ts
// Server function: validated input, caller's client, typed RPC.
export const getReviewSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => typedRpc(context.supabase, "review_summary", {}));
```

## Module requirements

### `platform` (done)

- No `@lovable.dev/*` build dependency; `vite.config.ts` lists plugins explicitly.
- `bun run build` produces a Node server locally and `.vercel/output` on Vercel.
- `.env` is never committed; `.env.example` documents every variable.

### `backend`

- New Supabase project `tech-radar-v2` in organisation `e20etools` (free plan, region `ap-south-1`).
- All migrations applied in order; migration check script passes; RLS enabled on every table.
- Storage buckets, auth settings (site URL, redirect URLs) and scheduled jobs recreated.
- Data copied from live, read-only: quadrants/sections, rings, technologies with stewardship,
  access state, assessments, history, committee decisions, menu, home layout, feature flags, site settings.
- Not copied: user accounts and passwords, audit log, AI usage, notifications, API keys, secrets.
  The owner creates his admin account in V2 and sets his own password.
- Ownership links that pointed at live user ids are re-linked to V2 accounts by email, or left empty.

### `local-run`

- Project placed in `Documents\tech-radar-v2`; `.env` filled with V2 keys (the owner pastes the secret key himself).
- `bun install` then `bun run dev` shows the home page with V2 data and no console errors.

### `assistant`

- Each technology is described to the model with: ring, quadrant, status, last ring move, last
  committee decision/approval, last update, owner and champion, next/last review dates, licence,
  security status, when to use / when not, alternative, teams using it, relations, assessment summary.
- Radar-wide questions ("which technologies are overdue for review?", "what does Sara own?") are
  answered by server-side tools, at most 3 tool rounds per question, counted in the AI budget.
- Answers cite the technology (`[ref:id]`) and link to it.
- Permission rule: all reads use the asking user's own client. The assistant can never reveal a
  field the user could not open in the UI. Verified by tests per role (guest, viewer, editor, admin)
  and prompt-injection tests.
- Site how-to questions ("how do I request a technology?") are answered from the built-in help.
- "Ask about this technology" entry point on the technology page.

### `navigation` (organisation proposals — owner may veto any line)

1. Top menu regrouped by task instead of one long "Analyze" list:
   `Radar · Technologies · Insights (History, Timeline, Trends, Compare, Inspector) ·
Governance (Requests, Committee, Review calendar) · Tools (AI Suggest, Dependencies — staff only)`.
   The single-item "Requests" group disappears. Admins can still edit the menu.
2. Technology page: an "at a glance" strip at the top of every detail style — ring, owner, last
   approval, last update, next review (with overdue badge).
3. "My work" hub for signed-in users: technologies I own, reviews due, my requests, votes waiting
   for me, unread notifications — one page, linked from the account menu.
4. Technologies list: quick filters "Owned by me", "Review overdue", "Changed in last 30 days".
5. Home page: unchanged.

### `polish`

- Same colours, typography, radar and home layout. Refinement only: consistent spacing and page
  headings, loading and empty states, focus rings, mobile header.
- Accessibility: zero critical/serious axe violations on Home, Technologies, Technology detail,
  Requests, Auth, Settings (WCAG 2.2 AA).
- Performance on Home (mobile profile): LCP < 2.5 s, CLS < 0.1, no long task over 200 ms during load.

### `launch`

- Vercel project in team `E20ETools`, function region matching the database.
- Environment variables set by the owner (secrets) and by the agent (public values).
- Scheduled jobs call `/api/public/jobs/*` with the cron secret.
- Preview deployment verified before any production alias; rollback = promote previous deployment.

## Testing Strategy

- Unit: `bun test`, colocated `*.test.ts`; every new rule in `assistant` and `navigation` gets a test first.
- Database: migration check script plus SQL checks on the new project (RLS on, row counts match the copy).
- Browser: runtime verification of each module on localhost (console clean, key flows).
- Reviews before launch: code review, security review, accessibility audit, performance audit.

## Boundaries

- Always: run typecheck, lint and unit tests before each commit; keep row-level security as the
  only authority for data access; one logical change per commit.
- Ask first: creating paid resources; any deploy or publish; schema changes beyond the existing
  migrations; adding dependencies; emailing anyone; permanent deletions.
- Never: write to the live site or its database; enter or store the owner's passwords or secret
  keys; re-add Arabic or RTL; weaken tests, lint rules or RLS to get to green; reveal data through
  the assistant that the user cannot see in the UI.

## Success Criteria

- [ ] `bun run ci` passes (typecheck, lint, 1640+ unit tests, migration check, build).
- [ ] V2 database has 122 migrations applied and the same technology count as live at copy time.
- [ ] Home page on `localhost:8080` renders the radar with V2 data, zero console errors.
- [ ] Assistant answers owner / last approval / last update / next review for any technology, with a
      citation, and refuses hidden fields for lower roles (tests per role pass).
- [ ] New menu grouping, "at a glance" strip, "My work" hub and quick filters work for each role.
- [ ] Accessibility and performance targets above are met and recorded.
- [ ] Vercel preview deployment returns 200 on `/`, `/api/public/health`, `/version.json`.

## Out of Scope (Deferred)

- Arabic/RTL — removed by decision.
- Moving the domain `radar.e20e.tools` to V2 — decided after V2 is accepted.
- Migrating live user accounts and passwords — needs a separate, careful plan.
- Email sending (Resend), SSO, admin MFA enforcement — configuration by the owner after launch.
- Vercel Analytics / Speed Insights — needs a CSP change; later.
- Native mobile app, new radar chart styles.

## Open Questions

1. Approve creating the Supabase project `tech-radar-v2` (free plan, $0, region Mumbai `ap-south-1`)?
2. Approve the four organisation proposals in `navigation`, or drop some?
3. Should the 12 test owner accounts be recreated in V2 so ownership stays visible?
