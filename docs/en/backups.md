# Backups and restore

## What is in a backup

One `.tar` file per backup, `radar-<date>-<time>-<kind>.tar`, with two parts:

- `database.dump`: the whole database (`pg_dump` custom format): radar content, users, settings,
  history.
- `storage.tar.gz`: the uploaded files (logos, attachments, images).

Kinds: `daily`, `manual` (Back up now), `pre-update`, `pre-restore` (made automatically before a
restore) and `uploaded`. Only daily backups are removed automatically (after `BACKUP_KEEP_DAYS`, 14 by
default); the others stay until you delete them.

The backups live in the `backups` Docker volume. `.env` is **not** in a backup: keep a copy of it
yourself. A backup restores into any installation, but the sign-in sessions and encrypted settings
(mail password, off-server copy passwords) need the same `APP_SECRET`.

## Schedule and checks

- Every night at `BACKUP_HOUR` (UTC, default 02:00). A failed attempt is retried after 30 minutes,
  at most three times a day.
- Every Sunday the night's backup is restored into a temporary database and checked (restore test).
- Administrators get an e-mail (once a day at most) when there has been no successful backup for
  26 hours, a restore test failed, an off-server copy failed or the disk is more than 90% full.

## Server administration > Backups

- **Back up now**, **Restore test**, **Download** (a link valid for 10 minutes), **Delete**.
- **Upload** a backup file from another installation; it is checked and added to the list.
- **Restore**: type `RESTORE` to confirm. The backup must first pass a restore test; a `pre-restore`
  backup of the current state is made; then the database and the files are replaced and the site
  restarts (about a minute). Kept from the running installation: the backup list, the server
  settings (address, mail, off-server copies) and the alert history.
- **Off-server copies**: S3 (and compatible), SFTP, SMB, WebDAV, or a mounted folder. New backups
  are copied within ten minutes of being made; changing the destination copies every backup again.
  A failed copy shows its error in the list and e-mails the administrators.
- **SMB**: Folder starts with the share name, then the folder inside it: `backups/tech-radar`
  for the share `backups`. Port 445; the user needs write access to the share.
- **SFTP host key**: paste the output of `ssh-keyscan -p PORT HOST` (every line) into
  "Known hosts". The copy is then refused if the server's key changes. Without it the key is not
  checked.

The admin panel only queues these tasks; the `backup` service carries them out, so the web app
never has access to Docker or to the backup folder.

## Encrypted off-server copies

With a public key configured, every off-server copy leaves encrypted as `FILE.tar.enc`
(X25519 + AES-256-GCM), so a leaked bucket or share holds nothing readable. The backups on the
server stay plain, so restore tests and restores from Server administration keep working.

```sh
# Once: make a key pair (any machine with Node.js, or the app container)
docker compose exec app node selfhost/scripts/backup-crypt.mjs keygen
```

Keep the **private** key offline (a password manager, a safe): without it the copies cannot be
read. Put only the **public** key (`tech-radar-backup-pub:...`) in `.env` as `BACKUP_PUBLIC_KEY`, then
`docker compose up -d` (Kubernetes: `backup.encryption.publicKey`). New copies are encrypted from
then on; copies already made stay as they are.

To restore from an encrypted copy, decrypt it, then upload the `.tar` in Server administration >
Backups (or restore it from the command line):

```sh
BACKUP_PRIVATE_KEY='tech-radar-backup-key:...' node selfhost/scripts/backup-crypt.mjs decrypt radar-20261203-020000-daily.tar.enc
```

## From the command line

```sh
docker compose exec backup sh /opt/backup.sh once backup
docker compose exec backup sh /opt/backup.sh once restore-test radar-20261203-020000-daily.tar
docker compose exec backup sh /opt/backup.sh once restore radar-20261203-020000-daily.tar
docker compose cp backup:/backups/radar-20261203-020000-daily.tar .     # copy one out
```

## A mounted folder (NFS share or second disk)

```sh
sudo selfhost/scripts/mount-offsite.sh nfs fileserver.example.com:/exports/radar
sudo selfhost/scripts/mount-offsite.sh disk /dev/sdb1
```

The share is mounted at `./offsite-folder` (added to `/etc/fstab` with `nofail`), and the app checks
that it can write there. Then choose **Mounted folder** under off-server copies. A folder on the same
disk as the backups is refused: it would not survive the loss of that disk.

- **NFS**: the app writes as user id 1000, and the server usually maps root to nobody
  (`root_squash`), so this server's root cannot set the owner. On the file server, give the exported
  folder to user id 1000 (for example `chown 1000 /exports/radar`) or make it writable for it.
- **At boot** the share is mounted before Docker starts (up to 30 seconds' wait). If it cannot be
  mounted, the site starts anyway and copies stop with "not mounted" (the administrators get an
  e-mail). Once the share is back, run the same `mount-offsite.sh` command again. A second disk set
  up before 0.1.6 waits up to 90 seconds and may report a permission error instead of "not mounted":
  run its `mount-offsite.sh disk` command once more to update it.
- To use another share or disk: `sudo umount offsite-folder`, remove its line from `/etc/fstab`, and
  run the script with the new one.

## On Kubernetes

The chart runs the same `backup.sh` as a daily CronJob into the `<release>-backups` volume, with the
same retention and Sunday restore test, plus a backup before every `helm upgrade`. Server
administration lists them; taking, restoring and deleting backups there is for Docker only.

```sh
# Back up now
kubectl -n tech-radar create job --from=cronjob/tech-radar-backup backup-now
# Restore (stops the site for a few minutes; takes a pre-restore backup first)
deploy/kubernetes/restore.sh radar-20261204-020000-daily.tar -n tech-radar -r tech-radar
```

Copying a file out and the other settings: [helm.md](helm.md#backups).
