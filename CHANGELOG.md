# Changelog — Tech Radar self-hosted

## 1.0.25 — 2026-12-11

Automatic release after #129 (Upstream sync 2026-12-11 (2): scan workflow hardening).

- [changed] CI: harden the scan workflow and allow reviewed false positives (#113)

## 1.0.24 — 2026-12-11

Automatic release after #127 (Upstream sync 2026-12-11: Radari name and CI fixes).

- [changed] CI: wait for the dpkg lock on shared runners; Trivy without Maven lookups (#114)
- [changed] CI: warm the dev server before browser runs; UI gate as its own job (#123)
- [changed] Rename the visible product to Radari (#122)
- [changed] Point the repository name at Radari-Main (#121)

## 1.0.23 — 2026-12-11

Automatic release after upstream sync #124.

- [changed] Automatic release after upstream sync #124.

## 1.0.22 — 2026-12-10

Automatic release after #119 (Verify upgrade backups and sync Settings and report previews).

- [changed] Preview quarterly reports and review settings drafts
- [changed] Verify backups before Self-Host upgrades

## 1.0.21 — 2026-12-10

Weekly release of the changes merged since 1.0.20.

- [changed] Coolify: one link through a generated coolify branch (#117)
- [changed] Coolify: working backup, correct site address, HTTPS step (#116)
- [changed] Deploy on Coolify with no input: Compose file and guide (#113)

## 1.0.20 — 2026-12-10

Automatic release after #114 (Upstream sync: Settings and quarterly reports from tech-radar-v2 6545800).

- [changed] Test desktop Settings and quarterly PDF downloads (#119)
- [changed] Simplify Settings navigation and improve theme contrast (#118)
- [changed] Fix quarterly radar snapshots and original entry rings (#117)
- [changed] Fix CI formatting and correct quarterly reports (#115)
- [changed] ci: simplify quality-scan to fast PR gate and nightly deep scan
- [changed] ci: run fast security checks on push/PR and schedule deep scan daily at 03:00 (+03)
- [changed] ci: add free DAST (ZAP/Nuclei), Policy (Conftest), Container (Dockle/Cosign), API (Spectral), and pre-commit

## 1.0.19 — 2026-12-08

Automatic release after #107 (Upstream sync: tech-radar-v2 1464843 (CI runners unchanged)).

- [changed] ci: upgrade DevSecOps quality & security scan
- [changed] CI: move to self-hosted runner + quality/security scan (#98)
- [changed] chore: let the pre-push hook find PostgreSQL and Playwright (#109)
- [changed] Keep checkouts in LF line endings (#108)

## 1.0.18 — 2026-12-08

Weekly release of the changes merged since 1.0.17.

- [changed] Pin the remaining actions, wait before dependency updates, newer docs packages (#101)
- [changed] CI: fix the gateway upgrade test; drop the retry on main (#98)

## 1.0.17 — 2026-12-08

Automatic release after upstream sync #95.

- [changed] Fix the flaky committee vote lock test (tech-radar-v2#107)

## 1.0.16 — 2026-12-07

Weekly release of the changes merged since 1.0.15.

- [changed] CI: shared gateway copy check, two-app test, draft releases, retry on main (#93)

## 1.0.15 — 2026-12-07

Weekly release of the changes merged since 1.0.14.

- [changed] Self-host: UPDATE with returned rows returns only the table's columns (#89)
- [changed] Shared gateway: several self-hosted apps on one server (#87)
- [changed] CI: Bump actions/upload-artifact from 4.6.2 to 7.0.2 (#88)

## 1.0.14 — 2026-12-07

Weekly release of the changes merged since 1.0.13.

- [changed] Accept the site address as Origin when a CDN forwards another Host (#85)

## 1.0.13 — 2026-12-07

Weekly release of the changes merged since 1.0.12.

- [changed] Drop a stored sign-in the server refuses, so the radar loads as a guest (#83)

## 1.0.12 — 2026-12-07

Weekly release of the changes merged since 1.0.11.

- [changed] Demo removal keeps examples an administrator changed; smoke checks guests see none after (#81)
- [changed] New installations start with the hosted look and demo data; admins can remove it (#80)

## 1.0.11 — 2026-12-07

Weekly release of the changes merged since 1.0.10.

- [changed] Fix first-administrator setup in browsers: Referrer-Policy same-origin on /setup (#78)

## 1.0.10 — 2026-12-07

Automatic release after upstream sync #75.

- [changed] test: make seven database tests pass on Windows (tech-radar-v2#106)

## 1.0.9 — 2026-12-07

Weekly release of the changes merged since 1.0.8.

- [changed] Re-run timed-out CI; weekly release re-check; signing key expiry warning (#68)

## 1.0.8 — 2026-12-07

Weekly release of the changes merged since 1.0.7.

- [changed] Check each release after publishing and bound every job's run time (#65)

## 1.0.7 — 2026-12-06

Weekly release of the changes merged since 1.0.6.

- [changed] Warn before SYNC_TOKEN expires, close resolved CI issues, release main weekly (#61)

## 1.0.6 — 2026-12-06

Automatic release after #57 (CI reliability; the first release opened by auto-release.yml).

- [changed] Re-run failed CI once on automated pull requests; Helm upgrade check waits 20 minutes

## 1.0.5 — 2026-12-06

Automatic release after upstream sync #54.

- [changed] Refresh the current-schema test snapshot to migration 0168 (tech-radar-v2#105)
- [changed] Each merged upstream sync is released by itself once its full CI passes, signed
  (auto-release.yml); auto-merge now merges with SYNC_TOKEN so that release can start.

## 1.0.4 — 2026-12-06

- [added] Component map: more views of the app's modules and checks on them (tech-radar-v2#103).
- [changed] Component map: switching between views is faster (tech-radar-v2#104).

## 1.0.3 — 2026-12-06

- [added] The Helm chart is signed with GPG: `tech-radar-1.0.3.tgz.prov` and `pgp-public-key.asc`
  are published next to `index.yaml`; check with `helm install --verify` (see docs/en/install.md).
- [fixed] Component map: one folder name for files directly in `src/` (tech-radar-v2#102).
- [fixed] The weekly upstream sync opens its PR in this repository (it picked tech-radar-v2), and
  auto-merge also arms on later pushes to a PR.

## 1.0.2 — 2026-12-06

- [added] MIT license: `LICENSE` in the repository and the Helm chart, `artifacthub.io/license`
  on the chart and `org.opencontainers.image.licenses` on the image.
- [changed] The image and the Helm chart on ghcr.io are public: they pull without signing in.
- [changed] Weekly upstream sync PRs (`upstream-sync/` branches) keep a merge commit when they
  merge by themselves.

## 1.0.1 — 2026-12-06

- [added] Settings -> System health -> Component map: the app's modules, what each depends on and
  what a change to it affects. Built from the code at image build time; admins only; file paths
  and counts, no source code.
- [changed] Every PR from this repository merges by itself once the required checks pass.

## 1.0.0 — 2026-12-06

First stable release. Upgrading from 0.1.17 needs no manual steps: data, keys and settings are kept.

- [changed] Image: rclone 1.76 (backups to S3 and other remote storage).
- [fixed] App: header no longer overflows at 1280 px; touch-sized controls on the security page
  and feature filters; a browser leaving mid-render is no longer recorded as a critical error
  (it queued an admin alert).
- [fixed] Every isolated test suite passes again in CI (UI quality gate, permissions,
  architecture snapshots).
- [changed] CI: actions/checkout 7, actions/setup-python 7, actions/upload-artifact 7.0.2.

## 0.1.17 — 2026-12-05 (pre-release)

- [fixed] Artifact Hub: a change's kind comes only from an explicit `[added]`, `[fixed]`,
  `[removed]`, `[deprecated]` or `[security]` at the start of its changelog entry, else "changed".
  0.1.16 guessed it from the wording and was listed as containing a security update; it does not.

## 0.1.16 — 2026-12-05 (pre-release)

- Helm chart: GPG signing when the repository has a `HELM_SIGNING_KEY` secret; the `.prov` file
  and the public key are published next to `index.yaml` and on the GitHub Release, and the
  `artifacthub.io/signKey` annotation gives Artifact Hub's "Signed" badge. See docs/en/helm.md,
  "Signing the chart". Without the secret nothing changes.
- Artifact Hub: change kinds from the changelog wording, and the maintainer's contact address.
  The wording rule marked this release as a security update by mistake; fixed in 0.1.17.
- Dependabot: weekly update PRs for the workflows' actions and the image's base images; nothing
  merges by itself.

## 0.1.15 — 2026-12-05 (pre-release)

**Published** 2026-12-05: images, chart (OCI and the Helm repository), operator, offline bundles
and the GitHub Release; every release file and the app image verify with `gh attestation verify`.
Listed on Artifact Hub (e20e-tools/tech-radar).

- Upstream: merged Tech Radar main (16 changes, cdbda4d). The scheduled sync had never run; it
  needs a `SYNC_TOKEN` secret because Tech Radar's repository is private.
- CI: upstream's isolated suites run the app with `supabase-js` against their stand-in, as upstream
  does (`vite.config.ts` test switch, refused by `vite build`); before, four suites failed on the
  self-host client (`feature_state_unavailable`, `/_selfhost/v1` refused). See
  docs/en/upstream-sync.md, "Upstream tests".
- Publish: the Helm repository push sets its git identity in the clone, so its retry (a rebase
  when the docs site pushed to gh-pages at the same moment) can commit; in 0.1.14 the retry
  failed and the job was re-run by hand.
- Artifact Hub: the chart repository is listed in the e20e-tools organization; `repositoryID`
  is set, so the metadata file published next to `index.yaml` gives the Verified publisher badge.

## 0.1.14 — 2026-12-05 (pre-release)

**Published** 2026-12-05: images, chart (OCI and the Helm repository), operator, offline bundles
and the GitHub Release; every release file and the app image verify with `gh attestation verify`.

- Publish: every file attached to the GitHub Release (offline bundles, chart, operator bundle,
  SBOM) gets a build provenance attestation; check one with
  `gh attestation verify FILE -R E20E-Tools/tech-radar-selfhost`. Attestations use
  `actions/attest`, which replaces the deprecated `actions/attest-sbom`, with the permission for
  the image storage record.
- Backups: the restore test's scratch database has a random name (it used the process number,
  which is often the same in a container, so two tests at once could drop each other's database).
- CI: the CloudNativePG backup task's file name is read by its pattern (the log mixes the progress
  line and the name in either order, which failed the restore test on the 0.1.13 merge); a
  failed task stops the wait at once and prints its pods' output.

## 0.1.13 — 2026-12-05 (pre-release)

- Helm: `postgres.cloudnativepg.enabled` runs PostgreSQL as a CloudNativePG `Cluster` (high
  availability, 3 instances by default) instead of the StatefulSet; the operator's RBAC covers it.
  CI installs it on kind with 2 instances, runs a backup and its restore test, deletes the
  primary and checks that the site's connection reaches the new one.
- Publish: the app image, the operator image and the chart are signed with cosign (keyless); the
  images get build provenance, the app image an SPDX SBOM (attested, and a workflow artifact).
  How to check them: docs/en/install.md, "Checking the images".
- Publish: the GitHub Release is created by the workflow (notes from this file, the chart, the
  operator bundle, the offline bundles and the SBOM attached); a manual run for a published version
  replaces its offline bundles. Artifact Hub: the chart carries this version's changes and
  pre-release mark; the repository metadata (`deploy/helm/artifacthub-repo.yml`) is published once
  its `repositoryID` is set.
- CI: `helm upgrade` from the previous release (built from its tag) to this commit keeps the data,
  the keys and the setup code, with the pre-upgrade backup; a `TechRadar` resource with
  CloudNativePG through the operator.
- Docs: Helm updates need `--reset-then-reuse-values`; `--reuse-values` fails on settings added
  since the installed version (found by the new upgrade test, from 0.1.11).
- Dependencies: development-only overrides for `cross-spawn` (7.1.2) and `minimatch` (11.0.10)
  clear the dependency audit (eslint's tool chain, development only).
- Docs: in the 0.1.12 tag some scripts are stored as not executable; the update guide runs them
  with `sh`.

**Published** (the Publish workflow on the tag, every job in one run): image, chart (OCI and Helm
repository), operator and its bundle, offline bundles (amd64, arm64), the SBOM, and the GitHub
Release with its notes. Signatures and attestations checked: `gh attestation verify` passes for the
provenance of both images and the app image's SBOM; cosign signatures pushed for the app image,
the operator image and the chart. The packages are still private.

## 0.1.12 — 2026-12-05 (pre-release)

Phase D (operations, following EA-Hub self-host) and phase C (cloud templates, not deployed).

**Added**

- Encrypted off-server copies: `BACKUP_PUBLIC_KEY` (Kubernetes `backup.encryption.publicKey`)
  sends `FILE.tar.enc` (X25519 + AES-256-GCM); `selfhost/scripts/backup-crypt.mjs`
  `keygen | encrypt | decrypt`. Backups on the server stay plain.
- Monitoring: `/metrics` behind `METRICS_TOKEN` (site, database, backup state). Chart
  `metrics.enabled`: ServiceMonitor, PrometheusRule (site/database down, slow database, memory,
  no backup for two days, failed backup, restore test or off-server copy), Grafana dashboard.
- Chart: `autoscaling` (HPA; needs ReadWriteMany), `podDisruptionBudget`, `networkPolicy`.
- `selfhost/scripts/rotate-secrets.sh` (database passwords, metrics token) and
  `selfhost/scripts/pg-major-upgrade.sh` (PostgreSQL 17 to 18 by backup and restore, old volume
  kept for rollback); `POSTGRES_IMAGE` in `.env`.
- GitOps examples (`deploy/gitops`: Argo CD, Rancher Fleet, staging and production values).
- Offline bundle (`selfhost/airgap/build-bundle.sh`, `load.sh`); `setup.sh` uses a loaded image
  when it cannot download one. Publish builds it for amd64 and arm64.
- Cloud templates (`deploy/cloud`): AWS ECS Fargate (CloudFormation), Azure Container Apps
  (Bicep/ARM), Google Cloud Run (Terraform), and `install.sh --target aws|azure|gcp`.
- Managed databases whose owner is not a superuser: a `service_role` bypass policy when
  BYPASSRLS cannot be granted, and the owner joins `postgres` for default privileges. The database
  address and passwords can be given as `DB_HOST`, `DB_OWNER_PASSWORD`, `DB_APP_PASSWORD`, ...
- Operator for OperatorHub/OLM (`deploy/operator`, `TechRadar` resource, channel alpha).
- Documentation site (MkDocs, GitHub Pages `/docs`) with the whole guide as PDF and Word.

**Fixed**

- The chart's pods restarted on the first upgrade after an install: their secret checksum came
  from freshly generated keys. It now hashes the values that set keys.

**Tested** locally (GitHub Actions does not run on this repository):

- Docker:
  - `/metrics`;
  - `rotate-secrets.sh all`;
  - `pg-major-upgrade.sh 18` with data kept, and its rollback;
  - the site on a managed-style PostgreSQL (owner not a superuser, with and without a `postgres` role);
  - the offline bundle installed in a container with no network.
- K3s 1.34:
  - the operator: install, no upgrade on reconciles, one upgrade per spec change, keys kept;
  - Helm with metrics, network policies (PostgreSQL blocked from other namespaces) and encryption;
  - an S3 off-server copy decrypted to a file identical to the backup;
  - an upgrade with a backup first.
- Offline checks only:
  - the cloud templates (cfn-lint, `az bicep build`, `terraform validate`);
  - the operator bundle (`operator-sdk bundle validate`);
  - the docs site and guide build.

**Not yet:** a live cloud deployment, a real OpenShift cluster, the community operator catalogs.

**Published:** image, chart (OCI and Helm repository), operator and its bundle, offline bundles
(amd64, arm64; rebuilt by hand after the tag run, whose bundle job failed on a non-executable
script, fixed in #22) and the documentation site.

## 0.1.11 — 2026-12-04 (pre-release)

Kubernetes, Rancher and OpenShift, following EA-Hub self-host's chart.

**Added**

- Backups on Kubernetes: a daily CronJob runs the same `backup.sh` as Docker (new `scheduled` mode:
  retention and the Sunday restore test; run again the same day, a manual backup) into its own
  `<release>-backups` volume, so Server administration lists every backup. A pre-upgrade hook
  takes a backup before each `helm upgrade`. The volume is held by the web pod (or by the cron
  pod when `replicaCount` is not 1), so `helm --wait` does not wait for the first backup. Values: `backup.enabled`, `backup.schedule`, `backup.keepDays`,
  `backup.beforeUpgrade`, `backup.storage.*`, `cron.timeZone`.
- `deploy/kubernetes/restore.sh FILE`: stops the site, restores a backup (restore test and a
  pre-restore copy first) and starts it again.
- OpenShift: `openshift.enabled` (no fixed user ids for restricted-v2, the Debian `postgres:17`
  image, a Route with edge TLS). The installer takes `--target openshift`, recognises an
  OpenShift cluster by itself and offers a host in the cluster's apps domain.
- Rancher: an install form (`questions.yaml`), `app-readme.md` and catalog annotations.
- `values.schema.json`: wrong values (an address with a path, passwords with symbols) stop the
  install with a clear message.
- `helm test`: a pod that checks `/_selfhost/v1/health`.
- Plain manifests for clusters without Helm: `deploy/kubernetes/tech-radar.yaml` (rendered by
  `render.sh`; CI checks it is current), `namespace.yaml`, `secret.example.yaml`.
- `selfhost/scripts/publish-chart.sh` and Publish workflow jobs: the chart to
  `oci://ghcr.io/e20e-tools/charts/tech-radar` and to a classic Helm repository on GitHub Pages
  (for Rancher repositories and `helm repo add`).

**Fixed**

- `backup.sh` had raw control characters (carriage returns) in two `tr`/`printf` calls; they are
  now written as `\r` and `\n`.

**Tested** (details in [helm.md](docs/en/helm.md#tested)): K3s 1.34 (upgrade from 0.1.10, backups,
restore test, pre-upgrade backup, `helm test`, `restore.sh`, plain manifests), OpenShift emulated
with random user ids, Rancher 2.12 install and upgrade through its Apps API.

**Published** (by the Publish workflow on the tag): the image
`ghcr.io/e20e-tools/tech-radar-selfhost:0.1.11` and `:latest` (amd64, arm64), the chart
`oci://ghcr.io/e20e-tools/charts/tech-radar` 0.1.11, and the Helm repository
`https://e20e-tools.github.io/tech-radar-selfhost` (GitHub Pages). Checked after publishing: the
image reports 0.1.11, `helm repo add` and `helm pull` give the chart with its Rancher form, and the
releases API returns 0.1.11 to the installer.

## 0.1.10 — 2026-12-04 (pre-release)

The installation follows EA-Hub self-host's way (the reference for this family of self-hosted
apps), with Tech Radar's names, scripts and data kept.

**Added**

- `deploy/install.sh`: one command for a Linux server (`curl … | sudo bash`) and for a Kubernetes
  or Rancher cluster (`--target kubernetes`). It installs what is missing (Docker through
  `prepare-server.sh`; kubectl and helm, checked against their published checksums), asks only that
  platform's questions, and updates the installation when run again. Options: `--address`,
  `--version`, `--dir`, `--namespace`, `--release`, `--set`, `--from`, `--no-firewall`, `--yes`,
  `--check`, `--uninstall`, `--purge`, and the same answers as `RADAR_*` environment variables.
  On Kubernetes it detects Rancher, Argo CD and Fleet installs, offers the cert-manager issuers,
  and prints the setup code. OpenShift and cloud targets are refused with a pointer to the docs.
- `deploy/install.ps1`: the same for Windows with Docker Desktop (installs it with winget when
  missing).
- The setup wizards read `RADAR_ADDRESS` and `RADAR_YES=1` (no questions: the server's public IP,
  else `localhost`). `update.sh` takes `--version X.Y.Z` and `--check`.
- `instances.sh`: `create NAME --address A`, `restart`, `logs`, and the `ls` / `rm` aliases.

**Changed**

- `prepare-server.sh` is EA-Hub's server preparation with Tech Radar's names: Docker from Docker's
  repository (conflicting packages removed after asking), log rotation, the docker group, clock
  sync, swap under 4 GB, the firewall (also 443/udp), automatic security updates, HTTPS checks
  (ports 80/443, Let's Encrypt, sslip.io, a private address behind NAT), then the newest release
  in `/opt/tech-radar`. Amazon Linux 2023 is supported; Debian 11 stops with a message.
- README in EA-Hub's layout: "One command", "Choose your platform", then one section per platform.
- The docs no longer say the repository is private. The image and chart packages are still private
  until the owner makes them public: until then the wizard builds the image.
- CI checks the bash scripts with `bash -n` and shellcheck. `cmd | grep -q` under `pipefail` is
  replaced: grep's early exit could make the pipeline fail by chance.
- The installers and the setup wizards ignore a `RADAR_VERSION` from the shell: Docker Compose
  would prefer it to `.env`, so an update or a rollback could start the wrong image.

**How it was tested** (by running it, before the tag):

- `install.sh --check` on Ubuntu 24.04, Debian 12, Rocky Linux 9, Fedora 42 and Amazon Linux 2023
  containers, also piped (`bash -s -- --check < install.sh`).
- A real install on Ubuntu 24.04 booting systemd (`--from`, `--yes`):
  - `prepare-server.sh` installed Docker 29.10 and turned on time sync.
  - The wizard built the image and started the site, with health `{"ok":true}`.
  - Then `--uninstall` (volumes kept), then `--uninstall --purge`: the backups were copied to
    `/opt/tech-radar-backups-…`, and the volumes and the folder were removed.
- Kubernetes on K3s 1.34, from a fresh Ubuntu client:
  - The installer downloaded kubectl and helm and checked their checksums.
  - It installed the chart with a Traefik ingress; health through the ingress returned ok and the
    setup code was printed.
  - A second run printed "Already on 0.1.9".
  - `--uninstall` kept the PVCs and the Secret, and reinstalling reused them (same setup code).
  - `--purge` removed everything labelled with the release.
- Windows 11 with Docker Desktop, `install.ps1 -From … -Yes` on ports 8088/8448:
  - The site was built and started, with health ok.
  - A second run printed "Already on".
  - `-Uninstall` kept the volumes; `-Uninstall -Purge` copied the backup out and removed the
    volumes and the folder.
- shellcheck (latest) is clean on every changed script; `dash -n` on the sh scripts.
- After the tag, on a fresh Ubuntu 24.04 host booting systemd, from the published files on `main`:
  - 0.1.9 installed by hand (`git clone`, `checkout 0.1.9`, `setup.sh`), then
    `curl …/deploy/install.sh | bash -s -- --yes` updated it to 0.1.10, with health ok.
  - `--uninstall --purge` through the one-liner removed it and copied the backups out.
  - A fresh one-liner install (`RADAR_ADDRESS=localhost`) installed 0.1.10, printed the setup code,
    and returned health ok.

**Published** (by hand, GitHub Actions being unavailable; private): `ghcr.io/e20e-tools/tech-radar-selfhost:0.1.10`
and `:latest` (amd64 and arm64, built from the tag as `publish.yml` does, with the commit as the
deployment identity) and the chart `oci://ghcr.io/e20e-tools/charts/tech-radar` 0.1.10. Checked by
downloading both: the image reports 0.1.10, and the chart has version and appVersion 0.1.10.

## 0.1.9 — 2026-12-03 (pre-release)

Upstream through 42fad6b: Architecture & diagrams follow-ups (#77, #78, #79).

**Added**

- From upstream:
  - The drift check compares the foreign keys of schema `public` only.
  - The tab gains "Tables not in the relations diagram" and a snapshot history.
  - A notice appears when `CRON_SECRET` is missing. The self-hosted edition always derives it from
    `APP_SECRET`, so the notice does not show here.
  - Jobs accept POST only, which is what the scheduler sends.
- `selfhost/db/migrations/2026-12-03-architecture-drift-notice.sql`: upstream's staged 0168
  (`architecture_drift_notice`, service role only). It tells active admins in the app, once per set
  of differences, when the database diagram no longer matches the live database. A unit test keeps
  it equal to upstream's SQL, and `adopted.json` maps the future upstream migration to it.

**Changed**

- Upstream now ships 0167 as a migration (#78). Installations that already ran the self-host copy
  record it as `adopted` instead of running it again.

**How it was tested** on the 0.1.8 test database, upgraded in place:

- `recorded 0167_architecture_snapshots.sql (already applied as selfhost/...)`, then the 0168 copy
  applied.
- The monthly job returned 200 with `drift: 0`.
- `architecture_drift_notice('deadbeef', 2)` gave 1 notice, and a repeat gave 0. It is executable
  by `service_role` and not by `authenticated`.
- GET on the job now returns 404.
- The tab shows the new cards, with no `CRON_SECRET` notice.

**Published** (by hand, GitHub Actions being unavailable; private): `ghcr.io/e20e-tools/tech-radar-selfhost:0.1.9`
and `:latest` (amd64 and arm64, built from the tag as `publish.yml` does, with the commit as the
deployment identity) and the chart `oci://ghcr.io/e20e-tools/charts/tech-radar` 0.1.9. 0.1.8 is not
published: 0.1.9 contains it.

## 0.1.8 — 2026-12-03 (pre-release)

Upstream through 5094a76 (Architecture & diagrams), with the self-host parts it needs.

**Added**

- Settings > System health > Architecture & diagrams (from upstream): the app's diagrams, a live
  snapshot of the running system and a database diagram check.
- `selfhost/db/migrations/2026-12-03-architecture-snapshots.sql`: upstream's staged migration 0167
  (snapshots table; catalog function for the service role only; admins read; the newest 24 kept),
  written so it can run twice. `selfhost/db/adopted.json` maps the upstream migration to it, so
  when upstream releases it, existing installations record it instead of running it again.
- The `architecture-snapshot` job, monthly (`13 3 1 * *`), from the `cron` service and the Helm
  chart's job runner.
- Deployment identity: `setup.sh`, `setup.ps1`, `update.sh` and publishing pass the commit to the
  image build (`GIT_COMMIT_SHA`); the site shows `selfhost-<release>-<commit>` and
  `self-hosted (<platform>)`. `RADAR_DEPLOYMENT_ID`, `RADAR_ENV` and `RADAR_REGION` in `.env`
  override them.
- Self-host diagrams (`selfhost/diagrams/`: services, TLS and volumes; scheduler, backups and
  updates), drawn with upstream's offline Mermaid renderer by `selfhost/scripts/diagrams.py` and
  shown in [docs/en/architecture.md](docs/en/architecture.md).

**Changed**

- Upstream's `architecture-diagrams.yml` workflow (it opens pull requests and needs a GitHub token)
  runs only in the upstream repository; here the diagrams arrive with each sync. Rebuild in the tab stays off and says why; nothing depends
  on it. The interactive code graph is a download, not a page on the site, so the
  Content-Security-Policy is unchanged.

**How it was tested**: a new database on PostgreSQL 16 with the built app: 168 migrations, the
self-host migration recorded; the catalog function executable by `service_role` only, the table
not readable by `anon` and not writable by `authenticated`; `run-job.mjs architecture-snapshot`
returned 200 and stored a snapshot with the deployment `selfhost-0.1.7-4e33e4575948` (before the
version bump); the tab shows "self-hosted (compose)", the commit, 154 tables and 69 foreign keys,
and the Rebuild button disabled with its explanation. The image built with the commit argument
(see the pull request). Unit tests cover the deployment identity, the adopted-migration mapping and
that every scheduled job has a route.

**Not published**: the 0.1.8 image and chart wait for the owner. Until then installations that
download the image stay on 0.1.7 (`update.sh` reports that it could not download 0.1.8 and changes
nothing); installations that build (`RADAR_BUILD=1`) update from the tag. The Helm chart in the registry stays at 0.1.7.

## 0.1.7 — 2026-12-03 (pre-release)

Kubernetes and Rancher: a Helm chart.

**Added**

- `deploy/helm/tech-radar` ([docs/en/helm.md](docs/en/helm.md)): the site (it brings the database
  up to date when it starts), the scheduled jobs (`cron.mjs`, the same list as the compose `cron`
  service, so the two cannot drift), PostgreSQL 17 running as its own user (or your own database),
  volumes for the uploaded files and the database, an optional Ingress, and a Secret whose keys are
  generated once and kept on upgrades and uninstall (optional keys such as the SMTP password are
  kept once set). Pods run as user 1000, group 0, without added privileges; `RADAR_PLATFORM` is
  `kubernetes`, so the admin panel leaves the address, HTTPS and backups to the cluster.
- `set-version.sh` also sets the chart's version and default image tag.

**How it was tested** on K3s 1.34 in a privileged container (its own volume; the image loaded into
the cluster, since images are not published yet): `helm lint`; install with `--wait` (ready in 27
seconds); the smoke test through a port forward (all checks, the first administrator through
`/setup`); the site through the Traefik ingress; the setup-code command from the install notes;
the app and database pods deleted, then `helm upgrade` with a changed setting: the Secret unchanged,
the administrator still signs in, the smoke test passes; the scheduled jobs run (health checks,
webhooks, mail).

**Published** (by hand, GitHub Actions being unavailable; private, like the repository):
`ghcr.io/e20e-tools/tech-radar-selfhost:0.1.7` and `:latest` (amd64 and arm64, built from the tag
as `publish.yml` does) and the chart `oci://ghcr.io/e20e-tools/charts/tech-radar` 0.1.7. Checked by
downloading: `setup.sh` on a new folder downloaded the image instead of building it (ready in 24
seconds, version 0.1.7, the smoke test passed); the chart installed from the registry on a new K3s
cluster and the smoke test passed. The docs explain the `read:packages` login.

Not yet run: Rancher's Apps page, a cloud cluster, an external database, `secrets.create=false`.

## 0.1.6 — 2026-12-03 (pre-release)

Certificates, the arm64 image and a second disk across a restart.

**Fixed**

- Off-server copies to a second disk: when the disk was not mounted and the installing user was not
  user id 1000 (for example a second user on an Ubuntu cloud server, where `ubuntu` is 1000), the
  copy failed with "EACCES: permission denied" instead of "not mounted". `setup.sh` creates
  `offsite-folder` readable only by its owner, so the app could not see the `.not-mounted` marker.
  `mount-offsite.sh` now opens the folder under the mount point to the app, and the app treats a
  folder it may not look into as not mounted.
- A missing second disk delayed Docker, and the site, by systemd's 90 seconds at boot (172 seconds
  until the site answered in the test). The fstab line now waits at most 30 seconds, as for NFS
  (41 seconds in the same test). Existing installations: run the `mount-offsite.sh disk` command
  once more.
- The image's build stage now runs on the build machine's architecture: its output is JavaScript,
  identical for amd64 and arm64. Building the arm64 image under emulation took about 35 minutes; it
  now takes about a minute. Only Node.js and rclone come per architecture.

**How it was tested**

- Certificates against Pebble (Let's Encrypt's ACME test server) on the compose network, with the
  site name pointing at Caddy, using a copy of the Caddyfile whose only change is the ACME directory:
  certificate requested on the first visit through a real TLS-ALPN-01 challenge, and through HTTP-01
  on port 80 (past the HTTP-to-HTTPS redirect); the chain verifies against Pebble's root; a name
  that is not the site's gets no certificate and Pebble receives no order for it; **Renew
  certificate** in Server administration gives a new certificate (new serial) about 4 seconds after
  Caddy restarts; with 5-minute certificates Caddy renewed three times by itself while the site kept
  answering.
- The arm64 image (QEMU in Docker Desktop): `process.arch` arm64, rclone for aarch64, the smoke test
  on a new installation (all checks), built both the old way and with the new build stage.
- A second disk on Ubuntu 24.04 booting systemd with udev: `mount-offsite.sh disk` (fstab by UUID),
  a copy to the disk, host restarts. In this test machine systemd does not follow devices (Docker
  Desktop's kernel makes it see "wsl", a container), so the disk never mounts at boot there: that run
  covers the disk-missing path (site back, copies stop with "not mounted", the same command mounts
  it again and the next copy succeeds). Mounting at boot on a real server is not yet run.

Not yet run: a real Let's Encrypt certificate on a public server; a second disk mounted at boot on a
real server.

## 0.1.5 — 2026-12-03 (pre-release)

Debian and Fedora.

**Fixed**

- `prepare-server.sh` stopped on Fedora 41 and later ("Unknown argument --add-repo"): dnf5 adds
  Docker's repository with `config-manager addrepo`. The script now uses that when dnf5 is present
  and the earlier syntax on RHEL, Rocky and Alma 8 to 10.
- Docs: supported systems are those Docker still publishes packages for. Debian 11 (out of support
  since August 2026, its packages moved to the archive) is replaced by Debian 12+; Fedora 41+; the
  tested versions are listed.

**How it was tested** (privileged containers booting systemd, each with its own Docker Engine):

- Debian 13 and Fedora 45 (dnf5, firewalld) by the documented steps as a user with sudo:
  `prepare-server.sh` (Docker, cron, the `docker` group; on Fedora http, https and 443/udp; a second
  run), `setup.sh`, the smoke test, `update.sh --auto weekly`, a host restart (site back by itself
  in 6 to 8 seconds) and the smoke test again.
- The repository part of `prepare-server.sh` on Rocky Linux 8, 9 and 10 (dnf 4) and Fedora; Docker's
  packages found for Rocky 8 and 10, Debian 12 and 13, Ubuntu 22.04 and 24.04.

Not yet run: a public (Let's Encrypt) certificate; a second disk across a restart.

## 0.1.4 — 2026-12-03 (pre-release)

First runs on hosts that boot with systemd (Ubuntu 24.04 and Rocky Linux 9 with firewalld), and
first NFS off-server copy.

**Fixed**

- `prepare-server.sh` under firewalld opened nothing: 0.1.3 passed services and a port to one
  `firewall-cmd` call, which refuses that, and still printed "opened". The calls are now separate,
  and a failing firewall command stops the script with an error.
- `prepare-server.sh` installs cron when it is missing (minimal images; Rocky), as `update.sh --auto`
  already told users it did, and adds the user who ran sudo to the `docker` group.
- `setup.sh` says when the user may not use Docker or Docker is not running, before writing `.env`.
- `update.sh` runs one update at a time: a second one (for example the automatic one) stops with
  "another update is running"; a lock left by a killed update is taken over.
- Mounted folder (NFS or second disk):
  - At boot the folder is mounted before Docker starts (`x-systemd.before=docker.service`, at most
    30 seconds' wait). Before, a share that mounted late left the app writing to the folder under
    it, on the system disk.
  - When the share is not mounted, copies stop with "not mounted" (a marker file under the mount,
    also added under a share mounted by an earlier version, and the same-disk check now runs
    before each copy, not only when saving).
  - NFS is mounted `soft` with a timeout, and the folder check answers within 20 seconds: when the
    file server goes away, saving and copying give "does not answer" instead of waiting forever
    (with the earlier hard mount they never returned, so no error and no e-mail).
  - `mount-offsite.sh` on NFS: no raw `chown` error or stack trace under root_squash, a message that
    says how to let the app write, refuses a second source for the same folder instead of ignoring
    it, updates the fstab line of an earlier version, and no longer enters the share as root (0.1.3
    stopped with "Permission denied" when run again on an NFS share).
- Docs: install steps that work as written (the folder under `/opt`, the `docker` group); Docker
  opens ports 80/443 itself, past ufw or firewalld; NFS ownership and boot behaviour.

**How it was tested** (privileged containers booting systemd, each with its own Docker Engine
installed by `prepare-server.sh`):

- Ubuntu 24.04: `prepare-server.sh` (Docker enabled and running, cron installed), `setup.sh` and the
  smoke test; a host restart brought the site back by itself in about 14 seconds. The automatic
  update fired from the real cron daemon and moved to a new release; a second update while one ran
  was refused; a stale lock was taken over. The documented install steps as a new user, and the
  messages for no Docker access and Docker stopped.
- Rocky Linux 9 with firewalld: `prepare-server.sh` through `dnf` (Docker, cronie, http, https and
  443/udp in the permanent and running configuration; a failing `firewall-cmd` stops it), `setup.sh`
  and the smoke test. The site answers from another machine; it stays reachable with http removed
  from firewalld (Docker's own rules).
- NFS v4 (kernel nfsd, root_squash): a share the app cannot write to (clear error, run again), a
  writable one, a copy from the admin API that appears on the file server as user 1000, the same
  command again, another share refused. Restart with the file server running (mounted before
  Docker) and stopped (Docker waited 30 seconds, the site came back, saving and copying stopped with
  "not mounted"), then the share back and the script run again: copies resumed. The file server
  stopped while mounted: saving and copying answered "does not answer" in 20 to 40 seconds, the
  site and sign-in kept answering, and copies resumed once the server was back.
- `mount-offsite.sh disk` with a fstab line from 0.1.3 (rewritten with the new options), the marker
  under the mount, a copy on the disk; `prepare-server.sh` with ufw active on the systemd host.
- The `update.sh` lock under Git Bash on Windows (live lock refused, stale lock taken over, removed
  on exit).

Not yet run: a public (Let's Encrypt) certificate; a second disk across a restart; Debian and
Fedora (dnf5 has a different `config-manager` syntax).

## 0.1.3 — 2026-12-03 (pre-release)

First run on Linux (Ubuntu 24.04 with its own Docker Engine) and first SMB off-server copy.

**Fixed**

- The scripts were stored without the executable bit, so `./prepare-server.sh`, `./setup.sh`,
  `./update.sh` and the scripts under `selfhost/` stopped with "Permission denied" on Linux.
- `prepare-server.sh` opened firewall ports even when ufw was installed but inactive ("inactive"
  contains "active"). Under firewalld it now also opens 443/udp (HTTP/3).
- `mount-offsite.sh`: an app that was already running kept writing to the folder underneath the new
  mount (the system disk), and the check blamed permissions. The script now starts a new app
  container, checks that the app sees the mounted file system (same device number; the host does
  not read the share, which root may not do on NFS) and can write to it, and can be run again,
  also from a site moved by `instances.sh migrate`.
- `instances.sh migrate`: a disk mounted for off-server copies is kept (the site's folder links to
  it); before, copies went to an empty folder on the system disk.
- The setup wizards use Caddy's own certificates for names under local-only domains (`.localhost`,
  `.internal`, `.lan`, `.local`, `.home.arpa`, `.test`), as they already did for private IP
  addresses. Before, such a site asked a public authority, never got a certificate and did not
  answer over HTTPS.
- SMB copies: the panel says that Folder starts with the share name (`share/folder`), and a missing
  share gives that explanation instead of only the server's message.

**How it was tested** (Ubuntu 24.04 in a privileged container running its own Docker Engine 29,
installed by `prepare-server.sh`; no systemd, so a stand-in starts `dockerd`):

- `prepare-server.sh` as root: Docker CE and Compose from download.docker.com; a second run says
  they are installed; ufw inactive (no rules), active (80/tcp, 443/tcp, 443/udp opened).
- `setup.sh localhost` as a user in the `docker` group: image built on Linux, the smoke test
  including the first administrator.
- SMB from the admin API to Samba 4.21 (`alpine` image): copy to `backups/tech-radar-backups`
  (same size on the share), Folder without the share name (the new explanation), wrong password
  (logon refused, shown in the list).
- `update.sh --auto weekly` and `daily` (one crontab line, replaced), then the crontab command run
  with cron's environment: pre-update backup, build, now on the new release (83 s); `--auto off`
  removes the line.
- `mount-offsite.sh disk` on an ext4 disk while the app runs, a "Mounted folder" copy that lands on
  that disk, a second run of the script; an app container started before the mount is detected
  (different device number) and replaced.
- `instances.sh migrate one` with that disk mounted (copies still land on it), then
  `instances.sh create two two.localhost` (internal certificate, HTTPS 200), unknown names refused
  (421), the smoke test on both sites, the administrator of one cannot sign in on two. A migrate
  that failed (a test-setup cgroup error) put the single installation back and left the mounted
  disk untouched.
- `setup.ps1` (Windows PowerShell 5.1) with Docker replaced by a stand-in: the `.env` it writes for
  `two.localhost`, `localhost`, a public name, private and public IP addresses, and `-Address`.

Not yet run: a public (Let's Encrypt) certificate, NFS, firewalld, a systemd host.

## 0.1.2 — 2026-12-03 (pre-release)

First release run end to end under Docker (Docker Desktop 29, Linux containers, Compose 5.8).

**Fixed**

- A new Docker Compose installation stopped at upstream migration 0161, which names the role
  `postgres`. The Compose database's owner is `radar_owner`, so that role did not exist. The
  bootstrap now creates it.
- `setup.ps1` stopped at the first Docker command: under Windows PowerShell 5.1 any progress line
  Docker writes to stderr was treated as a fatal error.
- `instances.sh` on Windows: Compose splits `COMPOSE_FILE` at `;` there, so each site now sets
  `COMPOSE_PATH_SEPARATOR=:`. A failed move now also removes the new clone, so it can be retried.
- `update.sh` and `instances.sh` under Git Bash: the container path `/opt/backup.sh` was rewritten
  into a Windows path, so the pre-update backup failed (and nothing was changed).
- `update.sh` runs from a copy of itself, because it checks out the new release while it runs.
- The setup wizards and `update.sh` stop waiting as soon as the app has restarted three times, and
  the wizards print the app's last log lines. Before, they waited ten minutes.
- When an administrator already exists, the setup code script says so instead of printing a code.
- Docs: running `update.sh` and `instances.sh` from Git Bash on Windows; platform status.

**How it was tested** (Docker Desktop on Windows 11):

- `setup.sh localhost` on a fresh clone: image build, five services healthy, the smoke test
  (including the first administrator through `/setup`), the radar in a browser.
- Backups through the `backup` service from the admin API: backup, restore test, copy to the
  mounted off-server folder, the RESTORE confirmation, restore (the app restarts by itself),
  sign-in afterwards. The `cron` service ran its 16 jobs.
- `update.sh`: to a working release (52 s), then to a release that cannot start. It went back to
  the previous release and restored the `pre-update` backup (82 s), and the smoke test passed
  afterwards.
- `instances.sh`: the single installation moved into site `one` with its data, site `two` created,
  the edge router sends `localhost` to one and `two.localhost` (HTTPS) to two, an unknown name is
  refused, an administrator of one site cannot sign in on the other, `instances.sh backup two`,
  and the smoke test passed on both sites.
- `setup.ps1 localhost` on a clone with Windows line endings, the smoke test, then
  `setup.ps1 -Address 192.168.1.50`: `https://192-168-1-50.sslip.io` with Caddy's internal
  certificate, and HTTP redirects to HTTPS.
- Still not run: a Linux host (`prepare-server.sh`), a public (Let's Encrypt) certificate, SMB copies.

## 0.1.1 — 2026-12-03 (pre-release)

Mail, off-server copies and certificate renewal, tested by running them (still without Docker).

**Fixed**

- Mail settings saved in Server administration now take effect at once; before, the server kept
  using the previous SMTP settings until it restarted (a corrected password still failed).
- Server alerts are no longer marked as sent when mail is not set up or sending fails; they are
  tried again on the next check (every ten minutes), and still sent at most once a day.
- Off-server copies: the stored error is rclone's error itself (no configuration-file notices),
  an old error no longer stays next to a later successful copy, and the SFTP known-hosts file and
  rclone's home folder use the system's temporary folder (Windows without containers).
- Docs: how to fill in the SFTP host key (it is optional, and checked only when given).

**How it was tested** (Windows 11, PostgreSQL 16, the built app server):

- SMTP: a local SMTP server with authentication. Wrong password refused, corrected password works
  without a restart, panel test message, password-recovery link, the app's own mail (with an
  attachment) through the Resend bridge, alerts for "no recent backup" and "off-server copy failed",
  retry after a failed send, once a day.
- Off-server copies through the admin API: rclone 1.76 SFTP, WebDAV and S3 servers. The copies are
  byte-identical (sha256), a known-hosts list is enforced (a wrong key is refused), a wrong password
  fails with a readable error, and no secret appears in the status.
- Certificate renewal: the Caddy start script removes the certificate listed by the panel, and Caddy
  (2.11, internal issuer) issues a new one (new serial number) after it is stopped through its admin
  API. The app's request over the admin socket (a Unix socket in the container) could not run on
  Windows.
- Still not run: anything under Docker, SMB copies, a real public (ACME) certificate.

## 0.1.0 — 2026-12-03 (pre-release)

First self-hosted edition, based on Tech Radar `6d09117` (upstream main, migrations through 0166).

**Added**

- In-app backend replacing Supabase: queries and functions under the app's row-level security,
  e-mail/password sign-in with two-step codes and recovery links, file storage, live updates,
  scheduled jobs, SMTP mail.
- Database setup from the upstream schema snapshot plus newer migrations; default settings and
  feature switches for new installations.
- Docker Compose installation: setup wizard (`setup.sh`, `setup.ps1`), server preparation,
  HTTPS with on-demand certificates (sslip.io for IP addresses, `TLS_ISSUER=internal` for closed
  networks), Server administration (address, HTTPS, mail, backups, off-server copies).
- Backups: daily with retention, weekly restore test, restore, upload, download, off-server copies,
  `mount-offsite.sh`; alerts to administrators.
- `update.sh` with backup and automatic rollback, `--auto weekly|daily|off`.
- Several sites on one server: `instances.sh` and the SNI/Host edge router.
- Upstream sync script and workflow, version script, self-host CI and publish workflows, unit and
  smoke tests.

**How it was tested** (Windows 11, PostgreSQL 16 locally; GitHub Actions was unavailable, so the
workflows were not run):

- Run for real: fresh installs (database setup, `/setup`, sign-in, the radar, Settings, feature
  switches, every page), file upload and signed links, two-step codes, live updates, recovery links,
  all 17 scheduled jobs through the job runner; backup, restore test, upload, delete and restore
  driven from the admin panel against the backup service script (run with `dash`); Caddy (2.11)
  in front of the app with internal certificates (HTTP by IP, redirect to HTTPS, certificates only
  for approved names); the edge router with two sites behind two Caddy instances (routing by SNI
  and Host, PROXY protocol, refusal of unknown and doubly-claimed names); the app started from
  exactly the files the image contains; `selfhost/tests/smoke.mjs` against a fresh install; upstream
  typecheck, lint, unit tests, migration check and build.
- Checked without running: `docker-compose.yml` (validated by Docker Compose 5.8), the Caddyfiles
  (validated by Caddy), shell scripts (syntax), `setup.ps1` (parsed). Not run: the Docker image
  build, Compose itself, `setup.sh`/`update.sh`/`instances.sh` end to end (no Docker engine on the
  test machine), `prepare-server.sh` on a Linux server, certificate renewal from the panel, a real
  public certificate (ACME through sslip.io or a domain), off-server copies to S3/SFTP/SMB/WebDAV,
  SMTP delivery and alert mails (the mail code was checked only with nodemailer's JSON transport).
- Fixed during testing: browser requests behind HTTPS were refused as cross-site (the app compared
  the `https://` origin with its internal `http://` address); verified afterwards through Caddy
  over HTTPS, where a cross-site request is still refused. An address saved in the panel no longer
  hides a later `setup.sh --address` change.
- The upstream sync was rehearsed against a synthetic upstream change (README edit, edit to a
  workflow this repository removed, new migration, regenerated snapshot).
- `bun audit --audit-level=moderate` reports four findings in cross-spawn and minimatch,
  which build tools pull in and the built server does not contain; upstream Tech Radar reports the
  same four. The mail library was updated to nodemailer 10.
