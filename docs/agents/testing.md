# Testing — agent rules

## root-39

- E2E security: `e2e/security` via disposable DB + local backend stand-in; real CSP kept, outbound blocked (docs/E2E-SECURITY.md). API paths never fall through to HTML (`refuseApiFallthrough`).

## root-40

- Tests: units deny fetch (real-module files: `OWN_PROCESS`); DB via socket-only `test:db`; U12 blocks hosted traffic; R23 checks DB identity/TLS; smoke GET-only.

## root-59

- Lint fails on unused imports/variables (`_` prefix ok); unused params allowed.

## Tooling separation

- Run cached ESLint and standalone Prettier sequentially; never embed Prettier in ESLint. Why: formatting workers previously stalled the full lint run.
- Quality commands: `bun run typecheck`, `bun run lint:eslint`, `bun run format:check`, `bun run lint`, `bun run test:unit`; `bun run check` runs types, lint and units.
- OWN_PROCESS files run individually; runner-budget mocks must not replace rate limiting or SSRF checks in other suites. Why: sharing those mocks produced false passes and failures in security assertions.
- Current-schema DB suite: `bun run test:db:current` builds each file's throwaway DB from `supabase/tests/schema-current.sql` + `reference-data.sql` (every migration; structure and built-in rows only). Add a test to `CURRENT_TESTS` once it targets today's model; refresh both files with `bun run test:db:current:snapshot -h <local> ...` after applying new migrations to a local throwaway DB. The older `test:db` keeps its own snapshot and replays. Why: the old snapshot predates many migrations and cannot test new rules.
- Browser flow `adopt-flow-browser` (move → cyber clearance → approve → Adopt) reuses the E2E security fixtures on its own ports (app 8093, backend 54997).
- Local gate: `bun run hooks:install` once per clone; `.githooks/pre-push` runs typecheck, lint, format, unit tests, migrations, build, bundle budget and (when PostgreSQL is installed) `test:db:current`. Why: CI can be unavailable.
