# GitOps (Argo CD and Rancher Fleet)

The examples are in [`deploy/gitops`](../../deploy/gitops/argocd/tech-radar-production.yaml).

Run Tech Radar in several environments, such as staging and production, where every change goes
through Git. The chart comes from the published repository, so your own config repository only
keeps **values files**.

```
deploy/gitops/
  values/staging.yaml            one site pod, built-in PostgreSQL, metrics
  values/production.yaml         managed PostgreSQL, encrypted off-server backup copies,
                                 ServiceMonitor + alerts + Grafana dashboard, network policies
  argocd/tech-radar-<env>.yaml   Argo CD Applications (multi-source: OCI chart + your values)
  fleet/<env>/fleet.yaml         Rancher Fleet bundles (Helm repository chart + your values)
```

CI renders both values files with `helm template`, so they stay valid as the chart changes. The
chart version pins move with each release (`selfhost/scripts/set-version.sh`).

## 1. Copy the values into your config repository

Copy `values/` to `tech-radar/values/` in your repository, then edit the host names, the database
address and the labels your Prometheus selects on.

## 2. Secrets: never in Git

The values use `secrets.create: false` and `secrets.existingSecret: tech-radar-secrets`. Create
that Secret with **Sealed Secrets** or **External Secrets** (from Vault, Azure Key Vault, AWS
Secrets Manager…).

- **Required keys:** `app-secret` (64 random characters; never change it), `db-owner-password`,
  `db-app-password` (letters and digits).
- **With `metrics.enabled`:** `metrics-token` (Prometheus sends it; the site checks it).
- **Optional keys:** `smtp-password`, `openai-api-key`, `groq-api-key`, `openrouter-api-key`.

For the production values, the managed database needs the owner user `radar_owner` with the
`db-owner-password`, a database `radar` and the `pgcrypto` extension available; the site creates
the schema and its own login role (`radar_app`) on first start.

## 3a. Argo CD

```bash
# after editing repoURL of your config repository
kubectl apply -f deploy/gitops/argocd/tech-radar-staging.yaml
kubectl apply -f deploy/gitops/argocd/tech-radar-production.yaml
```

To upgrade, raise `targetRevision` (for example from `0.1.11` to `0.1.12`) in a pull request. The
pre-upgrade backup hook runs during the sync.

## 3b. Rancher Fleet

In Rancher, open **Continuous Delivery → Git Repos → Add Repository**, point it at your config
repository, and set the paths `tech-radar/fleet/staging` and `tech-radar/fleet/production`. Target
each path at the right cluster group.

## Promotion flow

1. Raise the chart version in `staging` and merge.
2. Check **Server administration** (version, backups) and **Settings → System health** on staging.
3. Raise the same version in `production` and merge.
