# Tech Radar offline (air-gapped) bundle

An offline bundle holds everything needed to install Tech Radar on a network with no internet
access. Build it on a machine with internet access (Docker and Helm installed), from a checkout of
the release tag:

```bash
selfhost/airgap/build-bundle.sh 0.1.11 amd64        # or arm64; written to dist/
```

| In the bundle                                               |                                                      |
| ----------------------------------------------------------- | ---------------------------------------------------- |
| `images/images.tar.gz`                                      | Tech Radar, PostgreSQL 17 (Alpine and Debian), Caddy |
| `tech-radar-<version>.tgz`                                  | The Helm chart                                       |
| `docker-compose.yml`, `selfhost.env.example`, `setup.sh`, … | The Docker Compose installation                      |
| `load.sh`                                                   | Imports the images, or pushes them to your registry  |

Copy `tech-radar-airgap-<version>-<arch>.tar.gz` and its `.sha256` file to the offline network:

```bash
sha256sum -c tech-radar-airgap-<version>-amd64.tar.gz.sha256
tar xzf tech-radar-airgap-<version>-amd64.tar.gz && cd tech-radar-airgap-<version>-amd64
```

From 0.1.14 every release file also has a build provenance attestation. On a computer with the
[GitHub CLI](https://cli.github.com), before you copy the bundle in:

```bash
gh attestation verify tech-radar-airgap-<version>-amd64.tar.gz -R E20E-Tools/tech-radar-selfhost
```

## Docker Compose

```bash
./load.sh
./setup.sh
```

`setup.sh` uses the loaded image when it cannot download one. HTTPS: an internal address gets
Caddy's own certificate authority (`TLS_ISSUER=internal`, see [install.md](install.md)); Let's Encrypt needs the internet.

**Update offline**: unpack the newer bundle, run its `./load.sh`, then in the installation folder
take a backup and switch the version:

```bash
docker compose exec -T backup sh /opt/backup.sh once pre-update
sed -i 's/^RADAR_VERSION=.*/RADAR_VERSION=<new version>/' .env
docker compose up -d
```

## Kubernetes / OpenShift (internal registry)

```bash
./load.sh registry.internal:5000/tech-radar
helm upgrade --install tech-radar ./tech-radar-<version>.tgz -n tech-radar --create-namespace \
  --set siteUrl=https://radar.example.com \
  --set image.repository=registry.internal:5000/tech-radar/tech-radar-selfhost \
  --set postgres.image=registry.internal:5000/tech-radar/postgres:17-alpine
```

On OpenShift, add `--set openshift.enabled=true --set postgres.image=registry.internal:5000/tech-radar/postgres:17`.
The chart's backup jobs use the same PostgreSQL image.
