# Dependency audit status

Audit tool: `bun audit` (Bun 1.4.4). CI runs the full audit and blocks on **moderate**. The gate was
raised from `high` to `--audit-level=moderate` on 2026-11-04, after `bun audit` reported zero moderate
advisories; it must never be lowered again while moderates are at zero. Advisories are never
suppressed.

## Resolved (Nov 2026)

- **esbuild GHSA-67mh-4wv8-2f99 (moderate, <=0.24.2)** — only vulnerable copy was `esbuild@0.18.20` via
  `drizzle-kit@0.31.11 > @esbuild-kit/esm-loader@2.6.5 > @esbuild-kit/core-utils@3.3.2` (dev only).
  Fixed with the parent-scoped override `"@esbuild-kit/core-utils": { "esbuild": "0.25.12" }`, which
  reuses the esbuild version drizzle-kit already resolves. Other esbuild copies (0.25.12, tsx's 0.28.2)
  were already patched. Verified: core-utils transform, `drizzle-kit check`, frozen install, lint,
  typecheck, unit tests, migration check, isolated DB tests and production build.

- **minimatch GHSA-g3hv-75wg-m249 / CVE-2026-118764 (moderate, >=7.0.0 <11.0.1, first patched
  11.0.1)** — development/lint tooling only; never in the production bundle or server runtime.
  - The only actually vulnerable installed copy was `minimatch@10.2.6`, reached through
    `typescript-eslint@8.71.2 > @typescript-eslint/typescript-estree@8.71.2`.
  - `minimatch@3.1.5` (via `eslint@9.39.5`, `@eslint/config-array@0.21.2` and
    `@eslint/eslintrc@3.3.7`) is **outside** the advisory range (`>=7.0.0`) and was never
    vulnerable. `bun audit` had been listing it in the same advisory group as 10.2.6, which is why
    it looked like a second affected copy.
  - Fixed with the parent-scoped override
    `"@typescript-eslint/typescript-estree": { "minimatch": "11.0.4" }`, so only that subtree moves
    to the patched release; the eslint-side 3.1.5 tree is untouched.
  - No parent release accepts minimatch 11: `typescript-eslint`/`typescript-estree` 8.72.1 (latest)
    still declare `^10.2.2`, and `eslint@10.14.0` + `@eslint/config-array@0.23.5` declare
    `^10.2.6` / `^10.2.4`, which are themselves still vulnerable — so an ESLint 10 upgrade would not
    have resolved the advisory either. The override is therefore the only available fix, and it is
    outside the parent's declared range by design.
  - Compatibility verified before applying: `typescript-estree` ships as CommonJS and uses minimatch
    at exactly one call site (`useProgramFromProjectService.js`, `allowDefaultProject` pattern
    matching) via the named `minimatch()` export. minimatch 11.0.4 still resolves the `require`
    condition to a CommonJS build and still exports `minimatch()`; it drops `makeRe` and the
    default-export shape that `@eslint/eslintrc` needs, which is why the override is scoped to
    `typescript-estree` only and not applied globally. Node 22.23.4 satisfies minimatch 11's
    engines (`20 || >=22`).
  - Reachability in this repo is unchanged and still nil: `typescript-estree` calls minimatch only
    for `projectService.allowDefaultProject`, which `eslint.config.js` does not enable; no
    attacker-supplied glob reaches it.
  - Verified after the change: `bun audit` reports zero advisories, `bun install --frozen-lockfile`
    passes, lint (which loads `typescript-estree`), typecheck, formatting, 854 + 88 unit tests and
    the production build all pass, and the built bundle contains no minimatch code.

## Open

- None. `bun audit` (Bun 1.4.4) reports **zero advisories** across the locked packages, and the
  lockfile scan of production dependencies finds none either. The CI gate now blocks at
  `--audit-level=moderate` (raised 2026-11-04 with the user's approval), so any new moderate
  advisory fails CI.
- `xlsx` is installed from the SheetJS CDN and has no registry version, so it cannot be checked
  against the npm advisory database by either scanner. Manual check only.

## Lockfile changes (Nov 2026)

- Removed `esbuild@0.18.20` and its 22 `@esbuild/*@0.18.20` platform packages (the
  `@esbuild-kit/core-utils/esbuild` subtree); the override is recorded in `bun.lock` `overrides`.
- Bun 1.4.4 rewrote the lockfile header to `lockfileVersion: 3` and added an integrity hash for the
  `xlsx` CDN tarball. No other version changed. CI pins Bun 1.4.4 and `--frozen-lockfile` passes.
- Added the `@typescript-eslint/typescript-estree/minimatch` override: `minimatch@10.2.6` replaced by
  `minimatch@11.0.4`, which pulls `@isaacs/nonrecursive-glob-match@1.0.3` and keeps
  `brace-expansion@5.0.12`. The top-level `minimatch@3.1.5` used by eslint is unchanged, and no
  production dependency's resolution moved.

## Exposure summary

- Production dependencies (68): no known advisories (lockfile scan). `xlsx` is installed from the
  SheetJS CDN and cannot be checked against the npm advisory database.
- Both advisories found this cycle (esbuild, minimatch) were reachable only through development
  dependencies (drizzle-kit, eslint, typescript-eslint), which are not shipped in the built app or
  server runtime, and both are now resolved. Recheck when ESLint, `@eslint/config-array` or
  typescript-eslint adopt minimatch 11 natively, at which point the scoped override can be dropped.
