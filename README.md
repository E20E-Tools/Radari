# Tech Radar

Core features:

1. Interactive circular Radar visualization divided into 4 quadrants (e.g., Platforms & Infrastructure, Frameworks & Languages, Tools & DevOps, Data & AI) and 4 rings (Adopt, Trial, Assess, Hold).
2. Blips representing products/technologies plotted accurately across rings and quadrants, with hover tooltips and click-to-view details.
3. Search and filtering by quadrant, ring, tag, and change status (New, Moved in/out, No change).
4. Side-by-side or tabbed view: Interactive Radar visualization and categorized list view.
5. Item detail modal/drawer displaying product overview, evaluation rationale, ring status, and history.
6. Settings (`/manage`): one searchable area grouped as Overview, Content, Appearance, People & access, Governance, AI, Integrations, System and My preferences. Shared site settings (branding, radar design, navigation) use one Save/Discard bar; sign-in, features, AI and integration cards keep their own Save with reason/approval, and unsaved drafts are protected when you switch section, tab or page. Personal appearance is stored in this browser only.
7. Clean, modern responsive design in English (left-to-right) with dark/light mode. Legacy `?lang=ar` embed links still open, rendered in English; stored legacy Arabic fields are kept for compatibility.

## How it is built

![Tech Radar system map](diagrams/system-map.svg)

Tech Radar is a TanStack Start app (React 19) on Vercel with Supabase. The browser reads and writes PostgreSQL directly as the signed-in person, so row-level security and definer functions are the real permission checks; the web server adds server functions, scheduled jobs, private files and the optional outside services (AI, email, chat and developer tools).

![Database domains and the keys between them](diagrams/domain-map.svg)

The database's tables fall into eight domains; the radar catalogue is the hub the others point at. More diagrams (request flow, the full schema, complexity hotspots, the code graph) and the notes behind them are in [diagrams/ARCHITECTURE.md](diagrams/ARCHITECTURE.md).

## V2 — standalone edition

This edition has no Lovable dependency (code, packages, hosting or data): it runs on your own machine (`localhost:8080`) and on Vercel, against its
own Supabase project. Specification: [spec/SPEC-v2.md](spec/SPEC-v2.md).

### First run (once)

You need [Bun](https://bun.sh) 1.4+.

1. In the Supabase dashboard of the **new** project: reset the database password (Project Settings →
   Database), copy the **Session pooler** connection string (Connect) and the **secret key**
   (Project Settings → API Keys).
2. Copy `.env.example` to `.env` (or use the prepared `.env`) and fill in `SUPABASE_DB_URL` and
   `SUPABASE_SERVICE_ROLE_KEY`. Never commit `.env`.
3. Run:

```sh
bun install
bun run setup:media    # copies Archy, the intro video and the help booklet into public/media
bun run setup:db       # creates the schema and copies the radar content (empty projects only)
bun run dev            # http://localhost:8080
```

4. Sign up in the app, then make that account the administrator:

```sh
bun run setup:admin you@example.com
```

`setup:db` refuses a project that already has the schema, and never runs against the original
live project.

### Everyday commands

| Command                           | What it does                                  |
| --------------------------------- | --------------------------------------------- |
| `bun run dev`                     | Development server on http://localhost:8080   |
| `bun run build` / `bun run start` | Production build and Node server (`.output/`) |
| `bun run check`                   | Type check, lint and unit tests               |
| `bun run ci`                      | Everything CI runs, including the build       |

### Deploying to Vercel

Import the Git repository in Vercel (framework is detected; Nitro writes the Vercel output) and
set the variables from `.env.example` — not `SUPABASE_DB_URL`, which is only for setup. Set
`SITE_URL` / `VITE_SITE_URL` to the deployment's address. Scheduled jobs accept Vercel Cron
(`CRON_SECRET`); they are switched on only with the owner's approval. More hosting options:
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).
