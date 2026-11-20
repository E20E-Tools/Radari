/**
 * Strict IP literal parser (no DNS, no lenient forms). Used for SSRF address checks and rate-limit keys.
 * IPv4 must be four plain decimal octets (no octal/hex/short forms); IPv6 follows RFC 4291 text forms,
 * including "::" compression and an embedded dotted IPv4 tail. Zone ids ("%eth0") are rejected.
 */

export type ParsedIp = { version: 4; bytes: Uint8Array } | { version: 6; bytes: Uint8Array };

const OCTET = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

export function parseIpv4(s: string): Uint8Array | null {
  const parts = s.split(".");
  if (parts.length !== 4 || !parts.every((p) => OCTET.test(p))) return null;
  return Uint8Array.from(parts.map(Number));
}

export function parseIpv6(input: string): Uint8Array | null {
  const s = input.toLowerCase();
  if (!s.includes(":") || s.includes("%") || s.length > 45) return null;
  const halves = s.split("::");
  if (halves.length > 2) return null;
  const toGroups = (part: string): number[] | null => {
    if (part === "") return [];
    const out: number[] = [];
    const items = part.split(":");
    for (let i = 0; i < items.length; i++) {
      const g = items[i]!;
      if (i === items.length - 1 && g.includes(".")) {
        const v4 = parseIpv4(g);
        if (!v4) return null;
        out.push((v4[0]! << 8) | v4[1]!, (v4[2]! << 8) | v4[3]!);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
        out.push(parseInt(g, 16));
      }
    }
    return out;
  };
  const head = toGroups(halves[0]!);
  const tail = halves.length === 2 ? toGroups(halves[1]!) : [];
  if (!head || !tail) return null;
  // A dotted tail is only valid at the very end of the address.
  if (halves.length === 2 && halves[0]!.includes(".")) return null;
  let groups: number[];
  if (halves.length === 2) {
    const fill = 8 - head.length - tail.length;
    if (fill < 1) return null;
    groups = [...head, ...new Array<number>(fill).fill(0), ...tail];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;
  const bytes = new Uint8Array(16);
  groups.forEach((g, i) => {
    bytes[i * 2] = g >> 8;
    bytes[i * 2 + 1] = g & 0xff;
  });
  return bytes;
}

export function parseIp(input: string): ParsedIp | null {
  const s = input.trim().replace(/^\[(.*)\]$/, "$1");
  const v4 = parseIpv4(s);
  if (v4) return { version: 4, bytes: v4 };
  const v6 = parseIpv6(s);
  return v6 ? { version: 6, bytes: v6 } : null;
}

/** RFC 5952 canonical text (lowercase, longest zero run compressed, no leading zeros). */
export function canonicalIpv6(bytes: Uint8Array): string {
  const g: number[] = [];
  for (let i = 0; i < 16; i += 2) g.push((bytes[i]! << 8) | bytes[i + 1]!);
  let best = -1;
  let bestLen = 0;
  for (let i = 0; i < 8;) {
    if (g[i] !== 0) {
      i++;
      continue;
    }
    let j = i;
    while (j < 8 && g[j] === 0) j++;
    if (j - i > bestLen && j - i >= 2) {
      best = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = g.map((x) => x.toString(16));
  if (best < 0) return hex.join(":");
  return `${hex.slice(0, best).join(":")}::${hex.slice(best + bestLen).join(":")}`;
}

/** Rate-limit network key: IPv4 as-is, IPv6 canonicalised then grouped to its /64. */
export function ipNetworkKey(input: string): string | null {
  const p = parseIp(input);
  if (!p) return null;
  if (p.version === 4) return Array.from(p.bytes).join(".");
  const mapped = embeddedMappedV4(p.bytes);
  if (mapped) return Array.from(mapped).join(".");
  const net = new Uint8Array(16);
  net.set(p.bytes.subarray(0, 8));
  return `${canonicalIpv6(net)}/64`;
}

function embeddedMappedV4(b: Uint8Array): Uint8Array | null {
  for (let i = 0; i < 10; i++) if (b[i] !== 0) return null;
  return b[10] === 0xff && b[11] === 0xff ? b.subarray(12) : null;
}

function v4Blocked(b: Uint8Array): boolean {
  const [a, c] = [b[0]!, b[1]!];
  const third = b[2]!;
  return (
    a === 0 || // "this" network
    a === 10 ||
    a === 127 ||
    (a === 100 && c >= 64 && c <= 127) || // CGNAT
    (a === 169 && c === 254) ||
    (a === 172 && c >= 16 && c <= 31) ||
    (a === 192 && c === 0 && third === 0) || // IETF protocol assignments
    (a === 192 && c === 0 && third === 2) || // TEST-NET-1
    (a === 192 && c === 88 && third === 99) || // 6to4 relay (deprecated)
    (a === 192 && c === 168) ||
    (a === 198 && (c === 18 || c === 19)) || // benchmarking
    (a === 198 && c === 51 && third === 100) || // TEST-NET-2
    (a === 203 && c === 0 && third === 113) || // TEST-NET-3
    a >= 224 // multicast, reserved, broadcast
  );
}

function prefix(b: Uint8Array, bits: number[], len: number): boolean {
  for (let i = 0; i < len; i++) {
    const byte = i >> 3;
    const bit = 7 - (i & 7);
    if (((b[byte]! >> bit) & 1) !== bits[i]) return false;
  }
  return true;
}
function bitsOf(hex: string, len: number): number[] {
  const bytes = parseIpv6(hex)!;
  const out: number[] = [];
  for (let i = 0; i < len; i++) out.push((bytes[i >> 3]! >> (7 - (i & 7))) & 1);
  return out;
}
const V6_BLOCKED: [number[], number][] = (
  [
    ["::", 96], // unspecified, loopback, IPv4-compatible (deprecated)
    ["64:ff9b:1::", 48], // local-use NAT64 (RFC 8215)
    ["100::", 64], // discard-only
    ["2001::", 23], // IETF protocol assignments (incl. Teredo, benchmarking, ORCHID)
    ["2001:db8::", 32], // documentation
    ["2002::", 16], // 6to4 (embeds arbitrary IPv4)
    ["3fff::", 20], // documentation (RFC 9637)
    ["5f00::", 16], // SRv6 SIDs
    ["fc00::", 7], // unique local
    ["fe80::", 10], // link-local
    ["fec0::", 10], // site-local (deprecated)
    ["ff00::", 8], // multicast
  ] as const
).map(([h, l]) => [bitsOf(h, l), l]);

/**
 * True only for globally routable unicast addresses. Anything unparseable is not global.
 * IPv4-mapped (::ffff:a.b.c.d) and well-known NAT64 (64:ff9b::/96) addresses are judged by their
 * embedded IPv4 address; global unicast space outside 2000::/3 is rejected.
 */
export function isGlobalAddress(input: string): boolean {
  const p = parseIp(input);
  if (!p) return false;
  if (p.version === 4) return !v4Blocked(p.bytes);
  const b = p.bytes;
  const mapped = embeddedMappedV4(b);
  if (mapped) return !v4Blocked(mapped);
  if (prefix(b, bitsOf("64:ff9b::", 96), 96)) return !v4Blocked(b.subarray(12));
  if (V6_BLOCKED.some(([bits, len]) => prefix(b, bits, len))) return false;
  return (b[0]! & 0xe0) === 0x20; // 2000::/3
}
