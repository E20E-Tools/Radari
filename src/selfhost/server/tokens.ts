/**
 * Tech Radar self-hosted: keys derived from the one root secret (APP_SECRET), signed access
 * tokens (HS256 JWT), short signed links, field encryption and TOTP.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

function rootSecret(): string {
  const s = process.env["APP_SECRET"];
  if (!s || s.length < 32) throw new Error("APP_SECRET must be set (at least 32 characters)");
  return s;
}

const derived = new Map<string, Buffer>();
export function deriveKey(purpose: string, length = 32): Buffer {
  const k = `${purpose}:${length}`;
  let v = derived.get(k);
  if (!v) {
    v = Buffer.from(hkdfSync("sha256", rootSecret(), "tech-radar-selfhost", purpose, length));
    derived.set(k, v);
  }
  return v;
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export interface Claims {
  sub: string;
  role: "authenticated";
  aud: "authenticated";
  iss: string;
  iat: number;
  exp: number;
  email: string;
  session_id: string;
  aal: "aal1" | "aal2";
  amr: { method: string; timestamp: number }[];
  app_metadata: Record<string, unknown>;
  user_metadata: Record<string, unknown>;
  is_anonymous: false;
}

export const ACCESS_TTL = Number(process.env["ACCESS_TOKEN_TTL"] ?? 3600);

export function signJwt(payload: object): string {
  const header = b64u(JSON.stringify({ alg: "HS256", typ: "JWT", kid: "selfhost" }));
  const body = b64u(JSON.stringify(payload));
  const sig = createHmac("sha256", deriveKey("jwt")).update(`${header}.${body}`).digest();
  return `${header}.${body}.${b64u(sig)}`;
}

export function decodeJwt(
  token: string,
): { header: Record<string, unknown>; claims: Record<string, unknown>; signature: Buffer } | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    return {
      header: JSON.parse(Buffer.from(parts[0]!, "base64url").toString("utf8")),
      claims: JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")),
      signature: Buffer.from(parts[2]!, "base64url"),
    };
  } catch {
    return null;
  }
}

/** Signature and expiry only; session liveness is checked where it matters (auth service). */
export async function verifyAccessToken(token: string): Promise<Claims | null> {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const expect = createHmac("sha256", deriveKey("jwt")).update(`${parts[0]}.${parts[1]}`).digest();
  const got = Buffer.from(parts[2]!, "base64url");
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) return null;
  const d = decodeJwt(token);
  if (!d) return null;
  const c = d.claims as unknown as Claims;
  if (typeof c.exp !== "number" || c.exp * 1000 < Date.now()) return null;
  if (c.role !== "authenticated" || typeof c.sub !== "string") return null;
  return c;
}

/** A short signed value: `<payload b64url>.<hmac>` (file links, setup steps). */
export function signValue(purpose: string, payload: object): string {
  const body = b64u(JSON.stringify(payload));
  const sig = createHmac("sha256", deriveKey(`sig:${purpose}`))
    .update(body)
    .digest()
    .subarray(0, 24);
  return `${body}.${b64u(sig)}`;
}
export function readSignedValue<T>(purpose: string, value: string): T | null {
  const [body, sig] = value.split(".");
  if (!body || !sig) return null;
  const expect = createHmac("sha256", deriveKey(`sig:${purpose}`))
    .update(body)
    .digest()
    .subarray(0, 24);
  const got = Buffer.from(sig, "base64url");
  if (got.length !== expect.length || !timingSafeEqual(got, expect)) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

/** AES-256-GCM with a key derived for the purpose; output `v1:<iv>:<tag>:<data>` (base64url). */
export function encrypt(purpose: string, plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", deriveKey(`enc:${purpose}`), iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${b64u(iv)}:${b64u(c.getAuthTag())}:${b64u(data)}`;
}
export function decrypt(purpose: string, sealed: string): string {
  const [v, iv, tag, data] = sealed.split(":");
  if (v !== "v1" || !iv || !tag || !data) throw new Error("bad sealed value");
  const d = createDecipheriv(
    "aes-256-gcm",
    deriveKey(`enc:${purpose}`),
    Buffer.from(iv, "base64url"),
  );
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

/** The one-time code for the first-admin page: derived from APP_SECRET, so only the deployer can read it. */
export function setupCode(): string {
  const raw = deriveKey("first-admin-setup-code", 10);
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (const byte of raw) out += alphabet[byte % alphabet.length];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(s: string): string {
  return createHmac("sha256", "tech-radar-token").update(s).digest("hex");
}

// ------------------------------------------------------------------ TOTP (RFC 6238, SHA-1, 30 s, 6 digits)
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(s: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of s.replace(/=+$/, "").toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) continue;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
export function totp(secretB32: string, step: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac("sha1", unbase32(secretB32)).update(msg).digest();
  const off = h[h.length - 1]! & 15;
  const code = ((h.readUInt32BE(off) & 0x7fffffff) % 1_000_000).toString();
  return code.padStart(6, "0");
}
/** Returns the matched time step (±1 step drift) or null. */
export function checkTotp(secretB32: string, code: string, now = Date.now()): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now / 30_000);
  for (const s of [step, step - 1, step + 1]) {
    const expect = Buffer.from(totp(secretB32, s));
    if (timingSafeEqual(expect, Buffer.from(code))) return s;
  }
  return null;
}
