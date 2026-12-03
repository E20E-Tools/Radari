# Troubleshooting

| Symptom                                           | Look at / do                                                                                                          |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| The site does not open                            | `docker compose ps`, `docker compose logs app caddy`                                                                  |
| "Your connection is not private" / no certificate | DNS of the address points here? Ports 80/443 open? `docker compose logs caddy`. Closed network: `TLS_ISSUER=internal` |
| The setup code is lost                            | `docker compose exec app node selfhost/scripts/setup-code.mjs`                                                        |
| Start fails with "upstream migration ... failed"  | The database needs something from that migration; see docs/en/upstream-sync.md                                        |
| "No successful backup in the last 26 hours"       | `docker compose logs backup`; disk space (`df -h`)                                                                    |
| Restore test failed                               | `docker compose logs backup` names the failing statement                                                              |
| Mails are not sent                                | Server administration > Mail > Send a test message                                                                    |
| Jobs do not run                                   | `docker compose logs cron` (one line per job run)                                                                     |
| Port 80 or 443 is already in use                  | `sudo ss -ltnp 'sport = :80'` names the program; or set `HTTP_PORT`/`HTTPS_PORT`                                      |

More detail in the app's logs: set `SELFHOST_LOG_ERRORS=1` in `.env` and `docker compose up -d app`
to log every failed database call (no request data is logged).
