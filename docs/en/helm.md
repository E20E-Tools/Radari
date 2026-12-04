# Kubernetes and Rancher (Helm)

The chart in `deploy/helm/tech-radar` runs the site, its PostgreSQL 17 (or your own) and the
scheduled jobs. The address and HTTPS come from your ingress (and cert-manager), backups from your
cluster's tools.

## Install

The one-command installer does these steps for you (it installs kubectl and helm when missing, asks
the address and the cert-manager issuer, and updates the release when run again):
`curl -fsSL https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/deploy/install.sh | bash -s -- --target kubernetes`.

The chart and the image are published to GitHub Container Registry. While those packages are
private, log in with a token that has `read:packages` and give the cluster the same access with a
pull secret (once they are public, skip the login and the secret):

```sh
helm registry login ghcr.io -u YOUR-GITHUB-USER          # paste the token when asked
kubectl create namespace tech-radar
kubectl -n tech-radar create secret docker-registry ghcr-pull --docker-server=ghcr.io \
  --docker-username=YOUR-GITHUB-USER --docker-password=THE-TOKEN
helm upgrade --install tech-radar oci://ghcr.io/e20e-tools/charts/tech-radar --version 0.1.9 \
  -n tech-radar --set 'imagePullSecrets[0].name=ghcr-pull' \
  --set siteUrl=https://radar.example.com \
  --set ingress.enabled=true --set ingress.host=radar.example.com \
  --set ingress.tls=true --set ingress.annotations."cert-manager\.io/cluster-issuer"=letsencrypt
```

Then print the one-time setup code and create the first administrator at
`https://radar.example.com/setup`:

```sh
kubectl -n tech-radar exec deploy/tech-radar -- node selfhost/scripts/setup-code.mjs
```

The first start creates the database (one to three minutes). With no ingress, try it with
`kubectl -n tech-radar port-forward svc/tech-radar 8080:80` and `siteUrl=http://localhost:8080`.

From a checkout of the release tag, `./deploy/helm/tech-radar` works the same as the published
chart. The chart uses `ghcr.io/e20e-tools/tech-radar-selfhost:<version>` (amd64 and arm64); to use
your own registry, push the image there and set `image.repository`.

## What it creates

| Object                                    | Purpose                                                |
| ----------------------------------------- | ------------------------------------------------------ |
| Deployment `<release>`                    | The site (port 3000); brings the database up to date   |
| Deployment `<release>-cron`               | Scheduled jobs, the same list as the compose `cron`    |
| StatefulSet `<release>-postgres` + volume | PostgreSQL 17 (`postgres.enabled=false` for your own)  |
| Volume `<release>-storage`                | Uploaded files (kept on uninstall)                     |
| Secret `<release>`                        | Keys and passwords, generated once (kept on uninstall) |
| Service, Ingress (optional)               | `ingress.enabled`, `ingress.host`, `ingress.tls`       |

The pods run as user 1000, group 0 (the database as its own user 70) with no added privileges.

## Settings

All keys are in [values.yaml](../../deploy/helm/tech-radar/values.yaml). The main ones:

- `siteUrl` (required): the address people open.
- `secrets.appSecret`, `secrets.dbOwnerPassword`, `secrets.dbAppPassword`: empty = generated on
  the first install and kept on upgrades. Never change `appSecret` afterwards. Passwords: letters
  and digits. With `secrets.create=false`, `secrets.existingSecret` names your own Secret with the
  keys `app-secret`, `db-owner-password`, `db-app-password` (and optionally `smtp-password`,
  `openai-api-key`, `groq-api-key`, `openrouter-api-key`).
- `smtp.*`, `ai.*`: mail and AI providers (optional; secret values are kept once set).
- `externalDatabase.*` with `postgres.enabled=false`: PostgreSQL 16 or 17 with `pgcrypto`; the
  owner user creates the schema and the app's own login role (`radar_app`); `ssl: require` for
  managed databases.
- `trustProxyHops`: proxies in front of the app that add `X-Forwarded-For` (the ingress = 1).

## Updates

Run the same `helm upgrade --install` command with the new `--version` (or from a checkout of the
new release tag) and your values; the site brings the database up to date when it starts. Take a
backup first.

## Backups

On Kubernetes the admin panel leaves backups to the cluster. Back up:

- the database: `pg_dump` as `radar_owner` (for example a CronJob, or your managed database's
  backups), or the PostgreSQL volume with your snapshot tool (Velero, the storage's snapshots);
- the `<release>-storage` volume (uploaded files);
- the Secret `<release>` (without `app-secret`, sessions and saved keys cannot be read).

## Tested

In 0.1.7 on K3s 1.34 (in a container, with the image loaded into the cluster): install (ready in
27 seconds), the smoke test through a port forward, the site through the Traefik ingress, the app
and database pods deleted, `helm upgrade` (the Secret unchanged, the administrator still signs in),
scheduled jobs running. Not yet run: Rancher's Apps page, a cloud cluster, `postgres.enabled=false`
with an external database, `secrets.create=false`. After publishing: the chart installed from
`oci://ghcr.io/e20e-tools/charts/tech-radar` on a new K3s cluster, the smoke test passed.
