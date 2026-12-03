#!/usr/bin/env node
// Tech Radar self-hosted: edge router for several sites on one server (selfhost/scripts/instances.sh).
//
// It does not terminate TLS. It reads the requested name (SNI on 443, the Host header on 80) and
// passes the connection unchanged, behind a PROXY protocol v1 line, to that site's own Caddy, so
// every site keeps its own certificates, address changes and "New SSL certificate".
//
// Which site owns a name: the router asks each site's Caddy (http://<target>/_selfhost/tls/allowed)
// the same question Caddy asks before issuing a certificate. The first site that approves a name
// keeps it while it still approves it; a name two sites approve is refused. The table is kept in
// GATEWAY_DIR/routes.json; the sites are listed in GATEWAY_DIR/instances.json:
//   [{ "name": "sales", "target": "radar-sales-caddy" }, ...]
// (optional "httpPort" / "httpsPort" per site override the default target ports 80 / 443).
import { createServer, connect } from "node:net";
import { readFileSync, writeFileSync, renameSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";

const dir = process.env.GATEWAY_DIR || "/gateway";
const HTTP_PORT = Number(process.env.GATEWAY_HTTP_PORT || 80);
const HTTPS_PORT = Number(process.env.GATEWAY_HTTPS_PORT || 443);
const TARGET_HTTP = Number(process.env.GATEWAY_TARGET_HTTP_PORT || 80);
const TARGET_HTTPS = Number(process.env.GATEWAY_TARGET_HTTPS_PORT || 443);
const RECHECK_MS = 10 * 60_000;
const log = (...a) => console.log(`[gateway] ${new Date().toISOString()}`, ...a);

let instances = [];
let instancesMtime = 0;
let routes = loadJson(join(dir, "routes.json"), {}); // name -> { instance, checked }

function loadJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
function saveRoutes() {
  const file = join(dir, "routes.json");
  try {
    writeFileSync(`${file}.tmp`, JSON.stringify(routes, null, 1));
    renameSync(`${file}.tmp`, file);
  } catch (e) {
    log(`cannot save routes: ${e.message}`);
  }
}
function refreshInstances() {
  const file = join(dir, "instances.json");
  if (!existsSync(file)) return;
  const m = statSync(file).mtimeMs;
  if (m === instancesMtime) return;
  instancesMtime = m;
  const list = loadJson(file, []);
  instances = Array.isArray(list)
    ? list.filter((i) => i && /^[a-z0-9-]+$/.test(i.name) && i.target)
    : [];
  // Names of removed sites are released.
  for (const [name, r] of Object.entries(routes))
    if (!instances.some((i) => i.name === r.instance)) delete routes[name];
  log(`sites: ${instances.map((i) => i.name).join(", ") || "none"}`);
}
refreshInstances();
setInterval(refreshInstances, 5000).unref();

async function approves(instance, name) {
  try {
    const r = await fetch(
      `http://${instance.target}:${instance.httpPort ?? TARGET_HTTP}/_selfhost/tls/allowed?domain=${encodeURIComponent(name)}`,
      {
        signal: AbortSignal.timeout(3000),
        redirect: "manual",
      },
    );
    return r.status === 200;
  } catch {
    return false;
  }
}

const pending = new Map();
/** The site that owns a name, or undefined. */
async function resolve(name) {
  const known = routes[name];
  const owner = known && instances.find((i) => i.name === known.instance);
  if (owner && Date.now() - known.checked < RECHECK_MS) return owner;
  if (pending.has(name)) return pending.get(name);
  const p = (async () => {
    if (owner && (await approves(owner, name))) {
      routes[name] = { instance: owner.name, checked: Date.now() };
      return owner;
    }
    const yes = [];
    for (const i of instances) if (await approves(i, name)) yes.push(i);
    if (yes.length === 1) {
      routes[name] = { instance: yes[0].name, checked: Date.now() };
      saveRoutes();
      log(`${name} -> ${yes[0].name}`);
      return yes[0];
    }
    if (known) {
      delete routes[name];
      saveRoutes();
    }
    if (yes.length > 1)
      log(`${name} is claimed by ${yes.map((i) => i.name).join(" and ")}: refused`);
    return undefined;
  })().finally(() => pending.delete(name));
  pending.set(name, p);
  return p;
}

const validName = (n) =>
  typeof n === "string" && n.length <= 253 && /^[a-z0-9.-]+$/.test(n) && !n.startsWith(".");

/** SNI from a TLS ClientHello; undefined when incomplete, null when there is none. */
export function sniFrom(buf) {
  if (buf.length < 5) return undefined;
  if (buf[0] !== 0x16) return null; // not a handshake
  const recLen = buf.readUInt16BE(3);
  if (buf.length < 5 + recLen) return recLen > 16384 ? null : undefined;
  let p = 5;
  if (buf[p] !== 0x01) return null; // not a ClientHello
  p += 4 + 2 + 32; // handshake header, version, random
  if (p >= buf.length) return null;
  p += 1 + buf[p]; // session id
  if (p + 2 > buf.length) return null;
  p += 2 + buf.readUInt16BE(p); // cipher suites
  if (p >= buf.length) return null;
  p += 1 + buf[p]; // compression methods
  if (p + 2 > buf.length) return null;
  const end = p + 2 + buf.readUInt16BE(p);
  p += 2;
  while (p + 4 <= end && p + 4 <= buf.length) {
    const type = buf.readUInt16BE(p);
    const len = buf.readUInt16BE(p + 2);
    p += 4;
    if (type === 0x0000 && p + 5 <= buf.length) {
      const nameLen = buf.readUInt16BE(p + 3);
      if (buf[p + 2] === 0 && p + 5 + nameLen <= buf.length)
        return buf.toString("latin1", p + 5, p + 5 + nameLen).toLowerCase();
      return null;
    }
    p += len;
  }
  return null;
}

/** Host from the head of an HTTP/1 request; undefined when incomplete, null when there is none. */
export function hostFrom(buf) {
  const head = buf.toString("latin1", 0, Math.min(buf.length, 8192));
  const end = head.indexOf("\r\n\r\n");
  if (end < 0) return buf.length >= 8192 ? null : undefined;
  const m = /\r\nhost:[ \t]*([^\r\n]*)/i.exec(head.slice(0, end));
  if (!m) return null;
  return m[1].trim().toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}

function proxyLine(sock) {
  const strip = (a) => (a || "").replace(/^::ffff:/, "");
  const src = strip(sock.remoteAddress);
  const dst = strip(sock.localAddress);
  const fam = src.includes(":") || dst.includes(":") ? "TCP6" : "TCP4";
  return `PROXY ${fam} ${src} ${dst} ${sock.remotePort} ${sock.localPort}\r\n`;
}

function serve(port, parse, targetPort, kind) {
  const server = createServer((sock) => {
    let buf = Buffer.alloc(0);
    sock.setTimeout(10_000, () => sock.destroy());
    const onData = async (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const name = parse(buf);
      if (name === undefined) return;
      sock.off("data", onData);
      sock.pause();
      const site = validName(name) ? await resolve(name) : undefined;
      if (!site) {
        if (kind === "http")
          sock.end(
            "HTTP/1.1 421 Misdirected Request\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
          );
        else sock.destroy();
        return;
      }
      const up = connect(
        (kind === "http" ? site.httpPort : site.httpsPort) ?? targetPort,
        site.target,
        () => {
          sock.setTimeout(0);
          up.write(proxyLine(sock));
          up.write(buf);
          sock.pipe(up).pipe(sock);
          sock.resume();
        },
      );
      up.on("error", () => sock.destroy());
      sock.on("error", () => up.destroy());
      sock.on("close", () => up.destroy());
    };
    sock.on("data", onData);
    sock.on("error", () => {});
  });
  server.listen(port, () => log(`${kind} on :${port} -> sites' Caddy :${targetPort}`));
  return server;
}

if (process.argv[1] && process.argv[1].endsWith("router.mjs")) {
  serve(HTTP_PORT, hostFrom, TARGET_HTTP, "http");
  serve(HTTPS_PORT, sniFrom, TARGET_HTTPS, "https");
}
