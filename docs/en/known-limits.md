# Known limits (0.1.x)

- **Image and chart downloads.** The repository is public. The image (amd64 and arm64) and the
  Helm chart are published to GitHub Container Registry; while those packages are still private,
  downloading them needs a GitHub login with `read:packages`. Without it the setup wizard builds the
  image from the folder (`RADAR_BUILD=1`, several minutes) and `update.sh` builds each release from
  its Git tag; a cluster needs a pull secret ([helm.md](helm.md)). Releases are published by hand,
  after the owner approves, while GitHub Actions is unavailable.
- **Not packaged yet**: OpenShift, cloud templates (AWS, Azure, Google Cloud), offline (air-gap)
  bundle; the installer (`deploy/install.sh`) supports Docker, Kubernetes and Rancher only. The Helm
  chart ([helm.md](helm.md)) is published as an OCI chart (no classic chart repository or Rancher
  catalog form yet) and leaves backups to the cluster. The image runs on those platforms with the settings in
  [platforms.md](platforms.md), but there is no ready-made package or tested path.
- **Sign-in methods**: e-mail + password with optional two-step codes. Single sign-on (SAML, OIDC)
  and social sign-in from the hosted edition are not available.
- **Accounts**: there is no open self sign-up; administrators invite people (Settings > People &
  access), as on the hosted edition with sign-up limited.
- **E-mail** goes through your SMTP server (Server administration > Mail) instead of the hosted
  edition's mail provider; the app's own recipient rules still apply.
- **One app replica** per site with the Compose setup (the file storage is a local volume). For
  several replicas use a shared volume and the platform's load balancer.
- **Windows and Mac** with Docker Desktop are meant for trials and small teams.
