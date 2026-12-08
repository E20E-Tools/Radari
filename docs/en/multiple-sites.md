# Several sites on one server

Each site is a separate Tech Radar: its own folder (`instances/<name>`, a clone of the release),
`.env`, database, uploaded files, backups, certificates and CPU/memory limits. Sites share nothing
and do not depend on each other.

One small **gateway** listens on ports 80 and 443. It does not decrypt anything: it reads the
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
selfhost/scripts/instances.sh gateway status | routes | logs | restart
selfhost/scripts/instances.sh gateway update        # this folder to the newest release (the gateway too)
```

The gateway and `instances.sh` come from the main folder, not from the sites: after updating the
sites, run `gateway update`. A newer router restarts the gateway once (a second or two).

`create` prints the site's setup code. Inside `instances/<name>` the usual commands work
(`docker compose ...`, `./update.sh`).

## Moving a single installation into a site

```sh
selfhost/scripts/instances.sh migrate main [--address radar.example.com] [--yes]
```

A backup is taken first. The installation keeps its Compose project name, so it keeps its database,
files, backups and certificates, and its automatic updates (`update.sh --auto`) move with it. If it
does not start as a site, the single installation is started again.

## Several apps on one server (Tech Radar, EA-Hub, ...)

The gateway is shared by every self-hosted app built the same way (Tech Radar, EA-Hub, and later
ones). Each app ships the same `deploy/gateway/selfhost-gateway.sh` and `router.mjs`; the gateway
lives in `/opt/selfhost-gateway` (Compose project `selfhost-gateway`), whichever app started it.

Nothing extra is needed: install the second app as usual (`./setup.sh`). When its setup finds ports
80/443 taken by another app, it does not fail:

1. The other app is moved behind the shared gateway by its own `instances.sh` (a backup first, same
   data, same address; it needs a release that knows the shared gateway, so update it first).
2. The new app becomes site `main` behind the same gateway.
3. If both would use the server's bare IP address (`https://203-0-113-7.sslip.io`), the new app gets
   its own name under it: `https://radar.203-0-113-7.sslip.io` (EA-Hub: `hub.`). Domain names are
   kept as given; point each app's domain at the server.

A program outside Docker on ports 80/443 (nginx, Apache) is not moved: setup stops and says so.

On a server that already runs both apps as single installations (the second one without its
Caddy, because the ports were taken), update the one that holds the ports, then run the other's
`./setup.sh` again; see each app's update notes.

Layout of `/opt/selfhost-gateway` (a user without write access to `/opt` gets `~/.selfhost-gateway`;
`SELFHOST_GATEWAY_DIR` chooses another folder):

| Path                        | What                                                                                              |
| --------------------------- | ------------------------------------------------------------------------------------------------- |
| `sites.d/<app>--<site>.env` | one file per site, written by its app's `instances.sh`                                            |
| `config/sites`              | generated list the router reads (site, its Caddy, the path where it answers "is this name mine?") |
| `router.mjs`                | the newest router any app brought                                                                 |
| `gateway.env`               | the ports (`HTTP_PORT`/`HTTPS_PORT`, e.g. behind another proxy), then `gateway restart`           |

Adding or removing a site of any app only connects or disconnects the gateway from that site's
network: the other sites are not interrupted. `gateway restart` from either app restarts it for all.

Kubernetes, OpenShift and the cloud templates need none of this: each app gets its own Ingress or
load balancer name, and the cluster's ingress controller shares the ports.

## How a name finds its site

The gateway asks each site's Caddy whether the site serves that name (the same question Caddy asks
before requesting a certificate). The first site that says yes keeps the name while it still says
yes; a name two sites claim is refused. `instances.sh gateway routes` shows the table.

Isolation: every site has its own internal Docker network shared only by the gateway and that
site's Caddy. Each site's Caddy accepts the PROXY protocol (to see visitors' addresses) only from
private network addresses, and HTTP/3 is off behind the gateway.

Requires Docker Compose 2.24.4 or newer.
