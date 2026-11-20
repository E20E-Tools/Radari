# Hardening: Excel/CSV imports and radar write validation

## What I found (current state)

**Client**

- `data-safety.ts` allows 2000 rows for every mode, but the database import function refuses more than 1000 — the UI accepts files the database will reject.
- `ExcelImport.tsx` parses the whole sheet before checking how big it is.
- `sanitizeItems` cleans only name/description/rationale/badge — the ten optional columns (alternative, champion, teams, license, security status, review date, both links) get no cleaning or length limit at all.
- Formula protection uses a broad "starts with -" exemption, so `-1+HYPERLINK(...)` slips through, and a space before `=` is not caught.
- Five different CSV cell encoders exist (search.ts, editions.ts, Hold report, metrics, activity log, error report). The editions one has no formula protection at all.

**Database**

- `radar_mutate_item` caps the technology name at 120 characters; `radar_replace_all` does not — the mismatch the brief names.
- Neither function limits description/rationale/tag lengths, tag count, history size, or checks link schemes.
- The public-mirror sanitizer only allows `https://` for the documentation link and drops the ADR link entirely.

## Plan

### Phase A — shared rules and client code (no database change)

1. **One shared field-rule module** (`src/lib/item-field-rules.ts`): per-field maximum lengths (name 120, badge 60, description/rationale 5000, optional text columns 2000, short columns 120, links 2048), tags max 30 x 60 chars, history max 50 entries, id max 120. Over-limit values are **rejected with a clear row message**, not silently truncated.
2. **Strict formula neutralization**: a value is exempt only if it fully matches a strict number grammar (`-1`, `-1.5`, `1e-3`); `-1+HYPERLINK(...)`, `+HYPERLINK(...)`, `=HYPERLINK(...)`, `@SUM(...)`, and leading tabs/returns/spaces are all neutralized.
3. **One shared safe CSV encoder** used by every generated CSV: full export, editions export, Hold report, metrics, activity log, and the import error report.
4. **Link validation helper**: https only, no credentials in the URL, no javascript:/data: schemes — applied to both link fields on import.
5. **ExcelImport**: check the sheet's declared dimensions before parsing; enforce 1000 rows for add/update/merge and 2000 for replace, matching the database.
6. **Web Worker parsing: deferred.** The 5 MB file cap plus the dimension pre-check bound memory and parse time; a worker adds bundle complexity for no real gain at this size. I will document this decision rather than build it. Tell me if you want it anyway.

### Phase B — database enforcement (forward-only migration, needs your approval)

7. **Pre-flight report first**: a read-only query listing any existing records that would violate the proposed limits. If any exist, I stop and show you before touching anything.
8. **New migration**: a shared SQL validator used by both `radar_mutate_item` and `radar_replace_all` — same field lengths as the client, name capped at 120 everywhere (fixing the mismatch), tag/history caps, https-only links, and a total payload size cap. Invalid records are rejected, never truncated. Existing functions are replaced in place (CREATE OR REPLACE), no data is changed or deleted.

### Tests

9. Unit tests: every import mode, all the formula attack values from the brief, oversized fields, bad links, row-limit boundaries, and every CSV encoder path.
10. Database tests (isolated, socket-only): direct RPC calls that bypass the frontend — over-long names, bad schemes, oversized payloads, tag/history overflows — must all be rejected.

## Conflicts and notes

- Rejecting over-limit rows changes current import behavior (today they are silently truncated). This is what the brief asks for; the import preview will show exactly which rows were refused and why.
- The Arabic name/description fields stay accepted for compatibility, per the standing English-only rule.
- Phase B touches the live database, so I will stop for your approval after Phase A and after the pre-flight report, per your standing rules.
- Nothing is published; code syncs to GitHub only through the normal connection.
