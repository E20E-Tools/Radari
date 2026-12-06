# syntax=docker/dockerfile:1.7
#
# Tech Radar self-hosted image: the app's standalone Node server (TanStack Start / Nitro
# `node-server`) with its own PostgreSQL backend. No Supabase, no Vercel. See README.md.
#
# The same image runs:
#   node selfhost/scripts/start.mjs          the web app (default; brings the database up to date first)
#   node selfhost/scripts/migrate.mjs        database setup only (Helm Job, other platforms)
#   node selfhost/scripts/cron.mjs           the scheduled jobs (compose "cron" service)
#   node selfhost/scripts/run-job.mjs <job>  one scheduled job (Kubernetes CronJob)
#   node selfhost/scripts/setup-code.mjs     prints the one-time code of the first-administrator page
#   node deploy/gateway/router.mjs           the edge router for several sites on one server

ARG NODE_VERSION=22

FROM --platform=$BUILDPLATFORM oven/bun:1 AS bun
# Off-server backup copies (SFTP, SMB, WebDAV, S3, a mounted folder): the app runs rclone itself.
FROM rclone/rclone:1.76 AS rclone

# ---------- build ----------
# Runs on the build machine's own architecture: its output is JavaScript and empty folders, the
# same for amd64 and arm64, so an arm64 image needs no slow emulated build (only the runtime and
# rclone stages below are per architecture).
FROM --platform=$BUILDPLATFORM node:${NODE_VERSION}-bookworm-slim AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
ENV CI=1
COPY package.json bun.lock bunfig.toml ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY . .
# Never inherit a VERCEL flag: it would switch Nitro to the Vercel preset.
RUN env -u VERCEL bun run build && test -f .output/server/index.mjs
# Runtime dependency of the plain-Node scripts (migrate/start); the app itself is bundled.
RUN mkdir -p /runtime/node_modules && cp -r node_modules/postgres /runtime/node_modules/
# The runtime image has no shell: prepare the writable data folders here.
RUN mkdir -p /out/data/storage /out/backups /out/backup-incoming /out/offsite && \
    chmod -R 775 /out/data /out/backups /out/backup-incoming /out/offsite

# ---------- runtime ----------
# Distroless: Node.js and the C/C++ runtime libraries only (no shell, no package manager).
FROM gcr.io/distroless/nodejs${NODE_VERSION}-debian12:nonroot AS runtime
WORKDIR /app
# Empty: the version comes from selfhost/VERSION (publish passes the tag, which must match it).
ARG VERSION=
ARG UPSTREAM_COMMIT=
# This repository's commit (setup.sh, update.sh and publishing pass it): the deployment identity.
ARG GIT_COMMIT_SHA=
LABEL org.opencontainers.image.title="Tech Radar (self-hosted)" \
      org.opencontainers.image.description="Tech Radar with its own PostgreSQL: Docker Compose, Helm, Kubernetes or cloud containers" \
      org.opencontainers.image.source="https://github.com/E20E-Tools/tech-radar-selfhost" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="MIT"
ENV PATH=/nodejs/bin:/usr/local/bin:/usr/bin:/bin \
    HOME=/tmp \
    NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    STORAGE_DIR=/data/storage \
    BACKUP_DIR=/backups \
    SELFHOST_VERSION=${VERSION} \
    UPSTREAM_COMMIT=${UPSTREAM_COMMIT} \
    GIT_COMMIT_SHA=${GIT_COMMIT_SHA} \
    NODE_OPTIONS=--enable-source-maps

COPY --from=build --chown=1000:0 /app/.output ./.output
COPY --from=build --chown=1000:0 /runtime/node_modules ./node_modules
COPY --from=build --chown=1000:0 /app/drizzle/migrations ./drizzle/migrations
COPY --from=build --chown=1000:0 /app/supabase/tests/schema-current.sql /app/supabase/tests/reference-data.sql ./supabase/tests/
COPY --from=build --chown=1000:0 /app/selfhost/db ./selfhost/db
COPY --from=build --chown=1000:0 /app/selfhost/scripts ./selfhost/scripts
COPY --from=build --chown=1000:0 /app/deploy/gateway/router.mjs ./deploy/gateway/router.mjs
COPY --from=build --chown=1000:0 /app/package.json ./package.json
COPY --from=build --chown=1000:0 /app/selfhost/VERSION ./selfhost/VERSION
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
# Group 0 + group-writable: also runs under OpenShift's random user ids (always in group 0).
COPY --from=build --chown=1000:0 /out/data /data
COPY --from=build --chown=1000:0 /out/backups /backups
COPY --from=build --chown=1000:0 /out/backup-incoming /backup-incoming
COPY --from=build --chown=1000:0 /out/offsite /offsite
VOLUME ["/data/storage"]

USER 1000:0
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/_selfhost/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT []
CMD ["node", "selfhost/scripts/start.mjs"]
