# Updating

```sh
./update.sh            # the newest release
./update.sh 0.2.0      # a given release
./update.sh --yes      # without the question
```

On Windows, run these from Git Bash (installed with Git for Windows) in the installation's folder:
`sh ./update.sh`. The same applies to `selfhost/scripts/instances.sh`.

Each update:

1. makes a `pre-update` backup and restores it into a temporary database for verification. If
   either step fails, the previous release restarts with the original data;
2. switches to the new version: downloads its image, or, when the image is built locally
   (`RADAR_BUILD=1`, used when the image cannot be downloaded), checks out the release tag and builds it;
3. starts it (the database is brought up to date automatically) and waits until it answers;
4. if it does not start, goes back to the previous version and restores the `pre-update` backup.

**Automatic updates** (a cron entry on the server, installed by the script):

```sh
./update.sh --auto weekly     # Sunday 04:17 server time; or daily, or off
```

The log is in `update.log` next to the script; check it after an automatic update.

Several sites on one server: `selfhost/scripts/instances.sh update NAME`.

## Secrets

```sh
sh selfhost/scripts/rotate-secrets.sh app-db     # the app's database password (radar_app)
sh selfhost/scripts/rotate-secrets.sh owner      # the database owner's password (radar_owner)
sh selfhost/scripts/rotate-secrets.sh metrics    # the /metrics token
sh selfhost/scripts/rotate-secrets.sh all        # all of them (the metrics token only when it is set)
```

The new values go into `.env` (the old file is kept as `.env.bak-<time>`) and are never printed;
the site restarts and the script waits until it answers. `APP_SECRET` is never rotated: sessions,
signed links and saved keys depend on it. On Kubernetes, see [helm.md](helm.md#secrets).

## PostgreSQL major version (for example 17 to 18)

Tech Radar updates never change PostgreSQL's major version: its data files need a dump and
restore. When you choose to move:

```sh
sh selfhost/scripts/pg-major-upgrade.sh 18
```

It takes a backup and the database roles, stops the site, **copies the old data volume** to
`<project>_db-pg17`, starts PostgreSQL 18 on an empty volume (`POSTGRES_IMAGE` in `.env`), restores
the roles and the whole database (settings and backup history included) and starts everything.
The site is offline for a few minutes. At the end it prints the commands to go back to the copied
volume; when all is well, remove that volume to free the space. Uploaded files are not touched.
Several sites on one server: upgrade each site by hand the same way.
