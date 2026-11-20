/** Parses dependency manifests and matches package names to radar technologies. */
import type { RadarItem } from "@/lib/radar-types";

export type Ecosystem = "npm" | "pip" | "maven" | "gradle" | "unknown";
export interface Dependency {
  name: string;
  version: string;
}

export function detectEcosystem(text: string): Ecosystem {
  const t = text.trim();
  if (t.startsWith("{")) return "npm";
  if (/<project[\s>]|<dependency>/i.test(t)) return "maven";
  if (/\b(implementation|api|compile|testImplementation|runtimeOnly)\s*[("']/.test(t))
    return "gradle";
  if (/^[A-Za-z0-9_.-]+\s*(\[.*\])?\s*([=<>!~]=?|$)/m.test(t)) return "pip";
  return "unknown";
}

export function parseManifest(text: string): { ecosystem: Ecosystem; deps: Dependency[] } {
  const ecosystem = detectEcosystem(text);
  const deps: Dependency[] = [];
  if (ecosystem === "npm") {
    try {
      const j = JSON.parse(text) as Record<string, unknown>;
      for (const k of ["dependencies", "devDependencies", "peerDependencies"]) {
        const o = j[k];
        if (o && typeof o === "object")
          for (const [n, v] of Object.entries(o)) deps.push({ name: n, version: String(v) });
      }
    } catch {
      /* invalid JSON → no deps */
    }
  } else if (ecosystem === "maven") {
    for (const m of text.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
      const b = m[1]!;
      const g = b.match(/<groupId>\s*([^<]+?)\s*<\/groupId>/)?.[1] ?? "";
      const a = b.match(/<artifactId>\s*([^<]+?)\s*<\/artifactId>/)?.[1];
      const v = b.match(/<version>\s*([^<]+?)\s*<\/version>/)?.[1] ?? "";
      if (a) deps.push({ name: g ? `${g}:${a}` : a, version: v });
    }
  } else if (ecosystem === "gradle") {
    for (const m of text.matchAll(/["']([\w.-]+):([\w.-]+)(?::([\w.+-]+))?["']/g))
      deps.push({ name: `${m[1]}:${m[2]}`, version: m[3] ?? "" });
  } else if (ecosystem === "pip") {
    for (const line of text.split(/\r?\n/)) {
      const l = line.replace(/#.*/, "").trim();
      if (!l || l.startsWith("-")) continue;
      const m = l.match(/^([A-Za-z0-9_.-]+)(?:\[.*\])?\s*(.*)$/);
      if (m) deps.push({ name: m[1]!, version: m[2]!.trim() });
    }
  }
  const seen = new Set<string>();
  return {
    ecosystem,
    deps: deps.filter((d) => !seen.has(d.name.toLowerCase()) && seen.add(d.name.toLowerCase())),
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Candidate keys for a package: full name, scope-less name, artifact id, and common prefixes stripped. */
function keys(pkg: string): string[] {
  const p = pkg.toLowerCase();
  const parts = [
    p,
    p.replace(/^@[^/]+\//, ""),
    p.split(":").pop() ?? p,
    p.split("/")[0]!.replace(/^@/, ""),
  ];
  const more = parts.flatMap((x) => [
    x.replace(/^(spring-boot-starter-|py|python-)/, ""),
    x.replace(/(-js|js|-core|-clients|-client)$/, ""),
  ]);
  return [...new Set([...parts, ...more].map(norm).filter((k) => k.length >= 2))];
}

export type Verdict = "hold" | "review" | "adopt" | "unknown";
export interface Match {
  dep: Dependency;
  item: RadarItem | null;
  verdict: Verdict;
}

export function matchDependencies(deps: Dependency[], items: RadarItem[]): Match[] {
  const index = new Map<string, RadarItem>();
  for (const it of items) for (const k of [it.name, it.id]) if (k) index.set(norm(k), it);
  return deps.map((dep) => {
    const item =
      keys(dep.name)
        .map((k) => index.get(k))
        .find(Boolean) ?? null;
    const verdict: Verdict = !item
      ? "unknown"
      : item.ring === "hold"
        ? "hold"
        : item.ring === "adopt"
          ? "adopt"
          : "review";
    return { dep, item, verdict };
  });
}
