# Known limits (0.1.x)

- **No published image yet.** The setup wizard builds the image from the folder (`RADAR_BUILD=1`),
  and `update.sh` builds each release from its Git tag. Publishing images (`publish.yml`) needs
  GitHub Actions.
- **Not packaged yet**: OpenShift, cloud templates (AWS, Azure, Google Cloud), offline (air-gap)
  bundle. The Helm chart ([helm.md](helm.md)) is installed from this repository's folder (no chart
  repository yet) and leaves backups to the cluster. The image runs on those platforms with the settings in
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
