# Capability Map: Tech Radar V2 (standalone edition)

Status: proposed — awaiting owner approval (2026-11-20)

| Module id    | Responsibility                                                                                              | Depends on                |
| ------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------- |
| `platform`   | Build independent of Lovable; Node + Vercel targets; env contract; repo hygiene; CI                         | —                         |
| `backend`    | New Supabase project: full schema (migrations 0000–0121), auth, storage, scheduled jobs, copy of radar data | `platform`                |
| `local-run`  | Project on the owner's PC (`Documents\tech-radar-v2`), one-command start on `localhost:8080`                | `platform`, `backend`     |
| `assistant`  | AI assistant answers from all technology and site data the asking user may see                              | `backend` (runtime check) |
| `navigation` | Reorganised menu and page structure; technology "at a glance" strip; "My work" hub                          | —                         |
| `polish`     | Design refinement (same look, same home page), accessibility AA, performance                                | `navigation`              |
| `launch`     | Vercel project, environment variables, scheduled jobs, monitoring, rollback plan                            | all of the above          |

Build order: `platform` → `backend` → `local-run` → `assistant`, `navigation` (parallel) → `polish` → `launch`

Notes

- `platform` is already implemented and verified (commit `da7a515`).
- The live site `radar.e20e.tools` and its database are outside every module: read-only source for the data copy, never written.
