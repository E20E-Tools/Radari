# Updating

```sh
./update.sh            # the newest release
./update.sh 0.2.0      # a given release
./update.sh --yes      # without the question
```

On Windows, run these from Git Bash (installed with Git for Windows) in the installation's folder:
`sh ./update.sh`. The same applies to `selfhost/scripts/instances.sh`.

Each update:

1. makes a `pre-update` backup (and stops if it fails, changing nothing);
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
