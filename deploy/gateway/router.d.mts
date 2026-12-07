import type { Socket, NetConnectOpts } from "node:net";

export const GATEWAY_VERSION: number;
export const DEFAULT_PROBE: string;
export const MAX_PEEK: number;
export const FIRST_BYTES_MS: number;
export type Peek = { need?: true; bad?: true; name?: string | null };
/** A site behind the gateway: its Caddy on its edge network, and where it answers "is this name mine". */
export type Target = { upstream: string; probe: string };
export function cleanName(raw: unknown): string | null;
export function parseSni(buf: Buffer): Peek;
export function parseHttpHost(buf: Buffer): Peek;
export function proxyHeader(socket: Socket): string;
export function askSite(
  target: Target,
  name: string,
): Promise<"yes" | "no" | "error">;
export function parseSites(text: string): Map<string, Target>;
export type Resolver = {
  resolve(name: string): Promise<string | null>;
  table(): Record<string, string>;
};
export function createResolver(opts: {
  sites: () => Map<string, Target>;
  ask?: (target: Target, name: string) => Promise<"yes" | "no" | "error">;
  now?: () => number;
  log?: (message: string) => void;
  stateFile?: string;
}): Resolver;
export function handleConnection(
  socket: Socket,
  kind: "tls" | "http",
  opts: {
    resolver: Resolver;
    sites: () => Map<string, Target>;
    upstreamPort: number;
    connect?: (opts: NetConnectOpts) => Socket;
  },
): void;
