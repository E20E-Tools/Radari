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
