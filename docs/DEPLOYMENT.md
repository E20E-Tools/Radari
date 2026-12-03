# Running Tech Radar in your own data centre or cloud

This guide explains how to run Tech Radar outside its current managed hosting: on servers in your own data centre (on-premises) or on a public cloud (AWS, Azure, Google Cloud, Oracle, or a local cloud provider).

> Status: written from the code in this repository. It has not yet been tested end to end on an external host. Do a full trial on a staging environment before moving real users.

---

## 1. What you are deploying

Tech Radar has two parts:

| Part                | What it is                                                                                                                                           | Where it can run                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **Web application** | A TanStack Start (React 19, server-side rendering) app built with Vite. It serves the pages, the `/api/public/*` routes and the server functions.    | Vercel (current production), any Node.js 22 host, a container platform (Docker, Kubernetes, OpenShift), or Cloudflare Workers. |
| **Backend**         | PostgreSQL 15+ with Supabase services: Auth (sign-in), Storage (logo and request attachments), Realtime (live updates) and PostgREST (database API). | Self-hosted Supabase (Docker) in your data centre, or a managed Supabase project in the cloud.                                 |

The database schema, security rules (row-level security), functions and triggers are all in `drizzle/migrations/`, applied in file-name order.

```text
 Users ──HTTPS──> Reverse proxy / load balancer (TLS)
                        │
                        ▼
              Web application (Node 22)  ──>  AI provider (optional)
                        │
                        ▼
        Supabase: Auth · PostgREST · Storage · Realtime
                        │
                        ▼
                  PostgreSQL 15+
```

---

## 2. Requirements

**Web application server**

- Node.js 22 LTS and Bun 1.4.x (for building; `bun.lock` is the only lockfile)
- 2 vCPU, 2 GB RAM is enough for most organisations; run two or more copies behind a load balancer for high availability
- Outbound HTTPS to the backend, and to your AI provider if AI is used

**Backend**

- PostgreSQL 15 or newer, with the extensions Supabase installs (`pgcrypto`, `pg_cron` if you schedule jobs inside the database)
- Supabase services (self-hosted or managed)
- 4 vCPU, 8 GB RAM and SSD storage is a sensible starting point for self-hosted Supabase
- Daily backups and point-in-time recovery

**Network**

- A domain name and a TLS certificate (for example `radar.yourcompany.com`)
- A reverse proxy or load balancer (Nginx, HAProxy, F5, AWS ALB, Azure Application Gateway, etc.)
- An SMTP server for sign-in and notification emails

---

## 3. Set up the backend

### Option A — Self-hosted Supabase in your data centre

1. Follow the official guide: https://supabase.com/docs/guides/self-hosting/docker
2. Generate new secrets (`JWT_SECRET`, `ANON_KEY`, `SERVICE_ROLE_KEY`, database password). Never reuse example values.
3. Put the Supabase API gateway behind your reverse proxy with TLS, for example `https://radar-api.yourcompany.com`.
4. Configure SMTP in the Auth settings so sign-up confirmation and password-reset emails are delivered.
5. Set the Auth **Site URL** and allowed redirect URLs to your app address (for example `https://radar.yourcompany.com`).
6. Optional: configure single sign-on (Microsoft Entra ID / SAML / OIDC) in Auth.

### Option B — Managed Supabase in the cloud

1. Create a project at https://supabase.com and choose the region closest to your users or required by your data-residency rules.
2. Note the project URL, the publishable (anon) key and the service-role key.
3. Configure SMTP, Site URL and redirect URLs as in Option A.

### Apply the database schema

> **Important:** the migrations are incremental. They are **not** a complete installer for an empty database: the first file already expects base objects (for example `public.handle_first_admin()` and `public.radar_config`) that exist in the original backend. Before go-live, obtain a schema-only baseline dump of a working backend (`pg_dump --schema-only`, without data or auth users), restore it, and rehearse the full install on a disposable database. A fresh-database install has not yet been rehearsed.

After the baseline, apply the files in `drizzle/migrations/` that it does not already contain, **in order**:

```sh
export DATABASE_URL="postgresql://postgres:<password>@<db-host>:5432/postgres"
for f in $(ls drizzle/migrations/*.sql | sort); do
  echo "Applying $f"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "$f" || exit 1
done
```

Rules:

- Never edit a migration that has already been applied. Changes are always new, forward-only files.
- `bun run check:migrations` checks that the committed migration files are unchanged and consistent. It does **not** inspect your database.
- Run the database test suite against a **disposable** copy before production: `bun run test:db` (see `docs/E2E-SECURITY.md`).

### Storage buckets

The migrations create the policies; make sure these private buckets exist:

- `branding` — site logo (PNG, JPEG or WebP), served through the app at `/brand/...`
- `request-attachments` — files attached to technology requests

Keep both buckets **private**. The app serves files through its own routes and signed links.

### First administrator

New sign-ups get the _viewer_ role. After the first person signs up, promote them once from a privileged (service-role) database session using the built-in bootstrap function. It refuses to run when an admin already exists, and it records and audits the step. Do not insert into `user_roles` by hand:

```sql
select public.bootstrap_admin(
  (select id from auth.users where email = 'first.admin@yourcompany.com')
);
```

From then on, manage roles inside the app (Settings → People & access).

---

## 4. Configure the web application

Create the environment for the build and the running server. **Browser** values start with `VITE_` and are public; everything else is a server-only secret.

| Variable                                                                                                                                      | Required              | Purpose                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`                                                                                                                           | Yes                   | Backend URL used by the browser                                                 |
| `VITE_SUPABASE_PUBLISHABLE_KEY`                                                                                                               | Yes                   | Public (anon/publishable) key                                                   |
| `SUPABASE_URL`                                                                                                                                | Yes                   | Backend URL used by the server                                                  |
| `SUPABASE_PUBLISHABLE_KEY`                                                                                                                    | Yes                   | Public key used by the server                                                   |
| `SUPABASE_SERVICE_ROLE_KEY`                                                                                                                   | Yes                   | **Secret.** Privileged server work only                                         |
| `SITE_URL`                                                                                                                                    | Yes                   | Public address, e.g. `https://radar.yourcompany.com`                            |
| `CRON_SECRET`                                                                                                                                 | If jobs are scheduled | Shared secret for `/api/public/jobs/*` (`CRON_SECRET_PREVIOUS` during rotation) |
| `GROQ_API_KEY` / `OPENROUTER_API_KEY`                                                                                                         | For AI                | Key for the AI provider chosen in Settings → AI                                 |
| `RESEND_API_KEY`, `COMMITTEE_FROM_EMAIL`                                                                                                      | For email             | Weekly summary and committee emails                                             |
| `ENTRA_CLIENT_SECRET`                                                                                                                         | For Entra SSO         | Microsoft single sign-on                                                        |
| `GITHUB_TOKEN`, `GITHUB_ADR_TOKEN`, `ADR_ALLOWED_REPOS`, `ADR_ALLOWED_HOSTS`, `GITLAB_TOKEN`, `AZDO_PAT`, `JIRA_API_TOKEN`, `BACKSTAGE_TOKEN` | Optional              | Integrations                                                                    |
| `SLACK_WEBHOOK_URL`, `TEAMS_WEBHOOK_URL`                                                                                                      | Optional              | Chat notifications                                                              |
| `GITHUB_DIAGRAMS_TOKEN` (optional `GITHUB_DIAGRAMS_REPO`, `GITHUB_DIAGRAMS_REF`)                                                              | Optional              | Settings → System health → Architecture: start the diagram rebuild workflow     |
| `RADAR_DEPLOYMENT_ID`, `GIT_COMMIT_SHA`, `RADAR_ENV`, `RADAR_REGION`                                                                          | Optional (own server) | Shown in the architecture snapshot; Vercel sets its own                         |
| `DEPENDENCY_SCAN_INGEST_SECRET`, `DEPENDENCY_SCAN_REPOSITORY`                                                                                 | Optional              | Dependency monitoring                                                           |

Secrets must live only in the server environment or a secret manager (HashiCorp Vault, AWS Secrets Manager, Azure Key Vault, Kubernetes Secrets). Never put them in the database, in the repository, or in any `VITE_` variable.

---

## 5. Build and run

The build uses Nitro. Production runs on **Vercel** (Node.js functions): every merge to `main` deploys `radar.e20e.tools`, each branch gets a protected preview, and `vite.config.ts` passes the Vercel settings (including the cron list, which is empty until `CRON_SECRET` exists at build time). Nitro picks its target from the build environment; for your own servers build for Node.js with `NITRO_PRESET=node-server`. The client IP used for rate limits comes from the hosting edge (`x-vercel-forwarded-for` on Vercel, `cf-connecting-ip` on Cloudflare Workers); behind any other proxy set `CLIENT_IP_SOURCE` (see docs/OUTBOUND-HTTP.md). The self-hosted Node.js build has not yet been run end to end, so rehearse it on staging. Node.js 22 is recommended (no version is pinned); CI uses Bun 1.4.4.

```sh
bun install --frozen-lockfile
bun run ci                         # lint, typecheck, tests, migration check, build
NITRO_PRESET=node-server bun run build
```

This produces `.output/`. Start it with:

```sh
PORT=3000 node .output/server/index.mjs
```

### Docker

```dockerfile
# Build stage
FROM oven/bun:1.4 AS build
WORKDIR /app
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile
COPY . .
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV NITRO_PRESET=node-server
RUN bun run build

# Run stage
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY --from=build /app/.output ./.output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
```

```sh
docker build -t tech-radar \
  --build-arg VITE_SUPABASE_URL=https://radar-api.yourcompany.com \
  --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key> .
docker run -d -p 3000:3000 --env-file /secure/tech-radar.env tech-radar
```

`VITE_` values are baked in at build time, so build one image per environment (staging, production).

Add a `.dockerignore` next to the Dockerfile so local files and secrets never enter the image:

```text
node_modules
.output
.git
.env*
*.log
```

#### Docker Compose (single server)

```yaml
services:
  tech-radar:
    image: tech-radar:latest
    restart: unless-stopped
    env_file: /secure/tech-radar.env # server variables from section 4
    ports:
      - "127.0.0.1:3000:3000" # publish through the reverse proxy only
    healthcheck:
      test: ["CMD", "wget", "-qO-", "http://127.0.0.1:3000/"]
      interval: 30s
      timeout: 5s
      retries: 3
```

Run self-hosted Supabase with its own official Compose file; keep it on a private network that only this container and your administrators can reach.

### Kubernetes / OpenShift (outline)

- A `Deployment` with 2+ replicas of the image, readiness probe `GET /` on port 3000
- A `Secret` holding the server variables from section 4, mounted as environment variables
- A `Service` and an `Ingress`/`Route` with TLS for your domain
- A `HorizontalPodAutoscaler` if traffic varies

Minimal example:

```yaml
apiVersion: apps/v1
kind: Deployment
metadata: { name: tech-radar }
spec:
  replicas: 2
  selector: { matchLabels: { app: tech-radar } }
  template:
    metadata: { labels: { app: tech-radar } }
    spec:
      securityContext: { runAsNonRoot: true }
      containers:
        - name: web
          image: registry.yourcompany.com/tech-radar:1.0.0
          ports: [{ containerPort: 3000 }]
          envFrom: [{ secretRef: { name: tech-radar-env } }]
          readinessProbe: { httpGet: { path: /, port: 3000 }, periodSeconds: 10 }
          livenessProbe: { httpGet: { path: /, port: 3000 }, periodSeconds: 30 }
          resources:
            requests: { cpu: 250m, memory: 512Mi }
            limits: { memory: 1Gi }
---
apiVersion: v1
kind: Service
metadata: { name: tech-radar }
spec:
  selector: { app: tech-radar }
  ports: [{ port: 80, targetPort: 3000 }]
```

Create the secret from your environment file: `kubectl create secret generic tech-radar-env --from-env-file=/secure/tech-radar.env`.

### Reverse proxy (Nginx example)

```nginx
server {
  listen 443 ssl http2;
  server_name radar.yourcompany.com;
  ssl_certificate     /etc/ssl/radar.crt;
  ssl_certificate_key /etc/ssl/radar.key;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_buffering off;              # live updates and streamed AI answers
  }
}
```

The app sets its own Content-Security-Policy with per-request nonces. Do not add a second CSP header in the proxy, and do not strip the app's security headers.

### Cloud quick reference

| Cloud        | Web application                                        | Backend                                                                    |
| ------------ | ------------------------------------------------------ | -------------------------------------------------------------------------- |
| AWS          | ECS Fargate or EKS behind an ALB                       | Managed Supabase, or self-hosted Supabase on EC2 with RDS PostgreSQL       |
| Azure        | Azure Container Apps or AKS behind Application Gateway | Managed Supabase, or self-hosted on VMs with Azure Database for PostgreSQL |
| Google Cloud | Cloud Run or GKE                                       | Managed Supabase, or self-hosted on Compute Engine with Cloud SQL          |
| Vercel       | Node.js functions (current production)                 | Managed Supabase                                                           |
| Cloudflare   | Workers (`NITRO_PRESET=cloudflare-module`)             | Managed Supabase                                                           |

---

## 6. Scheduled jobs

Some features run on a schedule. Call these with `POST` and the header `Authorization: Bearer <CRON_SECRET>`, from cron, a Kubernetes `CronJob`, or your cloud scheduler. List the jobs in your copy with `ls src/routes/api/public/jobs`.

| Job                                                                  | Suggested schedule            |
| -------------------------------------------------------------------- | ----------------------------- |
| Health checks (`/api/public/jobs/health-checks`)                     | Every 5 minutes               |
| Weekly summary (`/api/public/jobs/weekly-digest`)                    | Weekly                        |
| AI trends (`/api/public/jobs/ai-trends`, if enabled)                 | Weekly, e.g. Monday 05:17 UTC |
| AI monthly review (`/api/public/jobs/ai-monthly-review`, if enabled) | Monthly                       |
| Webhook delivery (`/api/public/jobs/team-webhooks`)                  | Every few minutes             |
| Committee reminders (`/api/public/jobs/committee-reminders`)         | Daily                         |
| Tickets (`/api/public/jobs/ticketing`, if enabled and released)      | Every 5 minutes               |
| Architecture snapshot (`/api/public/jobs/architecture-snapshot`)     | Monthly, e.g. the 1st         |

Only schedule jobs for features you have switched on in Settings → System → Features.

Example crontab on a scheduler host (keep the secret in a root-only file):

```sh
*/5 * * * *  curl -fsS -X POST -H "Authorization: Bearer $(cat /secure/cron-secret)" https://radar.yourcompany.com/api/public/jobs/health-checks
*/5 * * * *  curl -fsS -X POST -H "Authorization: Bearer $(cat /secure/cron-secret)" https://radar.yourcompany.com/api/public/jobs/team-webhooks
0 7 * * *    curl -fsS -X POST -H "Authorization: Bearer $(cat /secure/cron-secret)" https://radar.yourcompany.com/api/public/jobs/committee-reminders
0 6 * * 1    curl -fsS -X POST -H "Authorization: Bearer $(cat /secure/cron-secret)" https://radar.yourcompany.com/api/public/jobs/weekly-digest
13 3 1 * *   curl -fsS -X POST -H "Authorization: Bearer $(cat /secure/cron-secret)" https://radar.yourcompany.com/api/public/jobs/architecture-snapshot
```

On Kubernetes use one `CronJob` per line with the same request.

---

## 7. AI features

AI is optional. Every AI call is budgeted and logged, and AI never edits the radar by itself.

- Choose the provider and model in **Settings → AI** and supply the matching server key (`GROQ_API_KEY` or `OPENROUTER_API_KEY`).
- Add a price for every model used (Settings → AI → prices) while a monthly spend limit is on; unpriced models are refused.
- All AI features (assistant, placement suggestions, request advice, insights and trends) use the single provider and model configured in Settings → AI; no other AI key is needed.
- Data residency: the provider address must match a built-in HTTPS allowlist, private network addresses are refused, and keys are supported only for Groq and OpenRouter. An internal AI endpoint therefore needs a code and security change; it cannot be set in Settings alone.

---

## 8. Security checklist before go-live

- [ ] TLS everywhere; HTTP redirects to HTTPS
- [ ] Service-role key and all secrets only in the server environment or secret manager
- [ ] Storage buckets private
- [ ] Admin MFA enforced (Settings → Sign-in & security)
- [ ] Sign-up limited to your email domains, or SSO only
- [ ] Database not reachable from the internet; only the app and Supabase services can connect
- [ ] Backups tested by restoring into staging
- [ ] `bun run ci` and `bun run test:db` passed on the exact release
- [ ] `bun run smoke` passed against staging (`SMOKE_URL=https://staging... SMOKE_APPROVED=true SMOKE_APPROVED_URL=<same as SMOKE_URL>`)

---

## 9. Updating

1. Take a database backup.
2. Apply only the **new** migration files, in order, on staging, then run the tests.
3. Build and deploy the new image to staging; run `bun run smoke`.
4. Get owner approval, then repeat steps 2–3 on production.
5. Roll back code by redeploying the previous image. Never drop schema; fix forward with a new migration.

See `docs/OPERATIONS.md` for the full runbook.
