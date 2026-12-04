# Several sites on one server

Each site is a separate Tech Radar: its own folder (`instances/<name>`, a clone of the release),
`.env`, database, uploaded files, backups, certificates and CPU/memory limits. Sites share nothing
and do not depend on each other.

One small **edge router** listens on ports 80 and 443. It does not decrypt anything: it reads the
requested name (TLS SNI, or the HTTP Host header), and passes the connection unchanged to that
site's own Caddy, which holds the site's certificates. So each site's address change and
"New SSL certificate" in Server administration work exactly as on a single installation.

```sh
selfhost/scripts/instances.sh create sales --address radar-sales.example.com
selfhost/scripts/instances.sh create hr    radar-hr.example.com --cpus 1 --memory 1g
selfhost/scripts/instances.sh list
selfhost/scripts/instances.sh update sales          # backup, update, rollback on failure
selfhost/scripts/instances.sh backup hr
selfhost/scripts/instances.sh stop hr | start hr | restart hr
selfhost/scripts/instances.sh logs hr app           # the last lines of a service's log
selfhost/scripts/instances.sh remove hr             # asks for the name; --delete-data also deletes its volumes
```

`create` prints the site's setup code. Inside `instances/<name>` the usual commands work
(`docker compose ...`, `./update.sh`).

## Moving a single installation into a site

```sh
selfhost/scripts/instances.sh migrate main
```

The installation keeps its Compose project name, so it keeps its database, files, backups and
certificates. If it does not start as a site, the single installation is started again.

## How a name finds its site

The router asks each site's Caddy whether the site serves that name (the same question Caddy asks
before requesting a certificate). The first site that says yes keeps the name while it still says
yes; a name two sites claim is refused. The table is in `instances/.gateway/data/routes.json`.

Isolation: every site has its own internal Docker network shared only by the router and that site's
Caddy. Each site's Caddy accepts the PROXY protocol (to see visitors' addresses) only from private
network addresses, and HTTP/3 is off behind the router.

Requires Docker Compose 2.24.4 or newer.
