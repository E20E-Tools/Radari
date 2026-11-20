# Tech Radar

Core features:

1. Interactive circular Radar visualization divided into 4 quadrants (e.g., Platforms & Infrastructure, Frameworks & Languages, Tools & DevOps, Data & AI) and 4 rings (Adopt, Trial, Assess, Hold).
2. Blips representing products/technologies plotted accurately across rings and quadrants, with hover tooltips and click-to-view details.
3. Search and filtering by quadrant, ring, tag, and change status (New, Moved in/out, No change).
4. Side-by-side or tabbed view: Interactive Radar visualization and categorized list view.
5. Item detail modal/drawer displaying product overview, evaluation rationale, ring status, and history.
6. Settings (`/manage`): one searchable area grouped as Overview, Content, Appearance, People & access, Governance, AI, Integrations, System and My preferences. Shared site settings (branding, radar design, navigation) use one Save/Discard bar; sign-in, features, AI and integration cards keep their own Save with reason/approval, and unsaved drafts are protected when you switch section, tab or page. Personal appearance is stored in this browser only.
7. Clean, modern responsive design in English (left-to-right) with dark/light mode. Legacy `?lang=ar` embed links still open, rendered in English; stored legacy Arabic fields are kept for compatibility.

- **Live site**: https://radar.e20e.tools
- **Stay in sync**: every accepted change is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and the project picks it up.

## Self-hosting

To run Tech Radar in your own data centre or on a public cloud (Docker, Kubernetes, AWS, Azure, Google Cloud), see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). It covers the backend setup, environment variables, Node.js build, Docker / Docker Compose, Kubernetes, reverse proxy, scheduled jobs, AI settings, a go-live security checklist and updates.

## Development

Prefer working locally? You need [Bun](https://bun.sh) (CI pins Bun 1.4.4). `bun.lock` is the only lockfile.

```sh
git clone <this-repository-url>
cd <repository-name>
bun install --frozen-lockfile
bun run dev
```
