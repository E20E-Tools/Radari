/**
 * Dependency manifest detection and parsing for technology usage discovery. Pure functions: no
 * network, no database. Parsers are deliberately tolerant line/regex readers (no code execution,
 * no XML/TOML engines) and every output is bounded and validated before it leaves this module.
 */
export const ECOSYSTEMS = ["npm", "maven", "gradle", "pypi", "go", "docker", "nuget"] as const;
export type Ecosystem = (typeof ECOSYSTEMS)[number];
export type ManifestKind =
  | "package.json"
  | "pom.xml"
  | "gradle"
  | "requirements"
  | "pyproject"
  | "go.mod"
  | "dockerfile"
  | "csproj";

export interface Finding {
  ecosystem: Ecosystem;
  package: string;
  version: string | null;
  manifest: string;
}

export const MANIFEST_LIMITS = {
  /** Largest manifest file read, in bytes. */
  fileBytes: 512 * 1024,
  /** Manifests read per repository (shallowest first). */
  perRepo: 40,
  /** Findings stored per repository (matches the database check). */
  findingsPerRepo: 2000,
  pathLength: 300,
} as const;

const SKIP_DIRS = new Set([
  "node_modules",
  "vendor",
  "third_party",
  "bower_components",
  ".yarn",
  ".git",
  "dist",
  "build",
  "target",
  "out",
  ".venv",
  "venv",
  "site-packages",
]);

/** Which manifest kind a repository path is, or null. Vendored and build output folders are skipped. */
export function manifestKind(path: string): ManifestKind | null {
  if (!path || path.length > MANIFEST_LIMITS.pathLength) return null;
  const parts = path.split("/");
  if (parts.slice(0, -1).some((p) => SKIP_DIRS.has(p.toLowerCase()))) return null;
  const file = parts[parts.length - 1]!;
  const lower = file.toLowerCase();
  if (file === "package.json") return "package.json";
  if (file === "pom.xml") return "pom.xml";
  if (lower === "build.gradle" || lower === "build.gradle.kts") return "gradle";
  if (/^requirements([-_.][a-z0-9_.-]+)?\.txt$/.test(lower)) return "requirements";
  if (lower === "pyproject.toml") return "pyproject";
  if (file === "go.mod") return "go.mod";
  if (lower === "dockerfile" || lower.startsWith("dockerfile.") || lower.endsWith(".dockerfile"))
    return "dockerfile";
  if (lower.endsWith(".csproj")) return "csproj";
  return null;
}

/** Picks the manifests to read: shallowest paths first, then alphabetical, capped per repository. */
export function selectManifests(paths: readonly string[], cap: number = MANIFEST_LIMITS.perRepo) {
  return paths
    .filter((p) => manifestKind(p) !== null)
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))
    .slice(0, cap);
}

const NPM_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const MAVEN_PART = /^[A-Za-z0-9_.-]{1,100}$/;
const PYPI_NAME = /^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/;
const GO_PATH = /^[A-Za-z0-9][A-Za-z0-9._~\-/]{0,212}$/;
const DOCKER_IMAGE = /^[a-z0-9][a-z0-9._\-/:]{0,212}$/;
const NUGET_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;

const cleanVersion = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t || t.includes("${") || t.length > 100) return null;
  return t;
};

/** PEP 503 normalised project name. */
export const pypiName = (n: string) => n.toLowerCase().replace(/[-_.]+/g, "-");

function parsePackageJson(text: string): Omit<Finding, "manifest">[] {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return [];
  }
  if (!json || typeof json !== "object" || Array.isArray(json)) return [];
  const out: Omit<Finding, "manifest">[] = [];
  for (const key of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    const deps = (json as Record<string, unknown>)[key];
    if (!deps || typeof deps !== "object" || Array.isArray(deps)) continue;
    for (const [name, version] of Object.entries(deps as Record<string, unknown>)) {
      const n = name.toLowerCase();
      if (n.length <= 214 && NPM_NAME.test(n))
        out.push({ ecosystem: "npm", package: n, version: cleanVersion(version) });
    }
  }
  return out;
}

const xmlTag = (block: string, tag: string) =>
  new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`).exec(block)?.[1] ?? null;

function parsePom(text: string): Omit<Finding, "manifest">[] {
  const body = text.replace(/<!--[\s\S]*?-->/g, "");
  const out: Omit<Finding, "manifest">[] = [];
  const blocks = [
    ...body.matchAll(/<parent>([\s\S]*?)<\/parent>/g),
    ...body.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g),
  ];
  for (const [, block] of blocks) {
    const g = xmlTag(block!, "groupId");
    const a = xmlTag(block!, "artifactId");
    if (!g || !a || !MAVEN_PART.test(g) || !MAVEN_PART.test(a)) continue;
    out.push({
      ecosystem: "maven",
      package: `${g}:${a}`,
      version: cleanVersion(xmlTag(block!, "version")),
    });
  }
  return out;
}

const GRADLE_CONFIGS =
  "implementation|api|compileOnly|runtimeOnly|testImplementation|testRuntimeOnly|testCompileOnly|annotationProcessor|kapt|ksp|classpath|developmentOnly|compile|testCompile|runtime";

function parseGradle(text: string): Omit<Finding, "manifest">[] {
  const body = text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
  const out: Omit<Finding, "manifest">[] = [];
  const dep = new RegExp(
    `\\b(?:${GRADLE_CONFIGS})\\s*\\(?\\s*(?:platform\\s*\\(\\s*)?["']([A-Za-z0-9_.-]+):([A-Za-z0-9_.-]+)(?::([^"'@]+))?(?:@[a-z]+)?["']`,
    "g",
  );
  for (const m of body.matchAll(dep)) {
    out.push({ ecosystem: "maven", package: `${m[1]}:${m[2]}`, version: cleanVersion(m[3]) });
  }
  const plugin =
    /\bid\s*\(?\s*["']([A-Za-z0-9_.-]{1,200})["']\s*\)?(?:\s*version\s*\(?\s*["']([^"']+)["'])?/g;
  for (const m of body.matchAll(plugin)) {
    out.push({ ecosystem: "gradle", package: m[1]!.toLowerCase(), version: cleanVersion(m[2]) });
  }
  return out;
}

/** "Django[argon2]>=4.2,<5 ; python_version>'3'" → name + version spec. */
function pypiRequirement(line: string): Omit<Finding, "manifest"> | null {
  const t = line.split(";")[0]!.trim();
  const m = /^([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*(.*)$/.exec(t);
  if (!m || !PYPI_NAME.test(m[1]!) || m[1]!.length > 214) return null;
  const spec = m[2]!.trim();
  if (spec.startsWith("@")) return { ecosystem: "pypi", package: pypiName(m[1]!), version: null };
  return { ecosystem: "pypi", package: pypiName(m[1]!), version: cleanVersion(spec) };
}

function parseRequirements(text: string): Omit<Finding, "manifest">[] {
  const out: Omit<Finding, "manifest">[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(^|\s)#.*$/, "").trim();
    if (!line || line.startsWith("-") || /^[a-z+]+:\/\//i.test(line)) continue;
    const r = pypiRequirement(line);
    if (r) out.push(r);
  }
  return out;
}

function parsePyproject(text: string): Omit<Finding, "manifest">[] {
  const out: Omit<Finding, "manifest">[] = [];
  let table = "";
  let inArray = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "").trim();
    if (!line || line.startsWith("#")) continue;
    if (inArray) {
      for (const s of line.matchAll(/["']([^"']+)["']/g)) {
        const r = pypiRequirement(s[1]!);
        if (r) out.push(r);
      }
      if (line.includes("]")) inArray = false;
      continue;
    }
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      table = header[1]!.trim();
      continue;
    }
    const pep621 =
      (table === "project" && /^dependencies\s*=/.test(line)) ||
      table === "project.optional-dependencies" ||
      table === "dependency-groups";
    if (pep621 && /=\s*\[/.test(line)) {
      const rest = line.slice(line.indexOf("[") + 1);
      for (const s of rest.matchAll(/["']([^"']+)["']/g)) {
        const r = pypiRequirement(s[1]!);
        if (r) out.push(r);
      }
      inArray = !rest.includes("]");
      continue;
    }
    if (/^tool\.poetry(\.group\.[^.]+)?\.(dev-)?dependencies$/.test(table)) {
      const kv = /^["']?([A-Za-z0-9][A-Za-z0-9._-]*)["']?\s*=\s*(.*)$/.exec(line);
      if (!kv || kv[1]!.toLowerCase() === "python") continue;
      const v =
        /^["']([^"']*)["']/.exec(kv[2]!)?.[1] ?? /version\s*=\s*["']([^"']*)["']/.exec(kv[2]!)?.[1];
      if (PYPI_NAME.test(kv[1]!))
        out.push({ ecosystem: "pypi", package: pypiName(kv[1]!), version: cleanVersion(v) });
    }
  }
  return out;
}

function parseGoMod(text: string): Omit<Finding, "manifest">[] {
  const out: Omit<Finding, "manifest">[] = [];
  let block = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!line) continue;
    if (block) {
      if (line === ")") {
        block = false;
        continue;
      }
    } else if (/^require\s*\($/.test(line)) {
      block = true;
      continue;
    }
    const m = block ? /^(\S+)\s+(v\S+)/.exec(line) : /^require\s+(\S+)\s+(v\S+)/.exec(line);
    if (m && GO_PATH.test(m[1]!))
      out.push({ ecosystem: "go", package: m[1]!.toLowerCase(), version: cleanVersion(m[2]) });
  }
  return out;
}

/** "docker.io/library/node:22-alpine" → { package: "node", version: "22-alpine" }. */
export function dockerImage(ref: string): { package: string; version: string | null } | null {
  let r = ref.trim();
  if (!r || r.includes("$") || r.toLowerCase() === "scratch") return null;
  let version: string | null = null;
  const at = r.indexOf("@");
  if (at >= 0) {
    version = r.slice(at + 1);
    r = r.slice(0, at);
  }
  const slash = r.lastIndexOf("/");
  const colon = r.lastIndexOf(":");
  if (colon > slash) {
    version = r.slice(colon + 1);
    r = r.slice(0, colon);
  }
  r = r
    .toLowerCase()
    .replace(/^(index\.)?docker\.io\//, "")
    .replace(/^library\//, "");
  if (!DOCKER_IMAGE.test(r)) return null;
  return { package: r, version: cleanVersion(version) };
}

function parseDockerfile(text: string): Omit<Finding, "manifest">[] {
  const out: Omit<Finding, "manifest">[] = [];
  const stages = new Set<string>();
  for (const raw of text.replace(/\\\r?\n/g, " ").split(/\r?\n/)) {
    const m = /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(raw);
    if (!m) continue;
    const ref = m[1]!;
    if (!stages.has(ref.toLowerCase())) {
      const img = dockerImage(ref);
      if (img) out.push({ ecosystem: "docker", ...img });
    }
    if (m[2]) stages.add(m[2].toLowerCase());
  }
  return out;
}

function parseCsproj(text: string): Omit<Finding, "manifest">[] {
  const body = text.replace(/<!--[\s\S]*?-->/g, "");
  const out: Omit<Finding, "manifest">[] = [];
  const ref = /<PackageReference\b([^>]*?)(\/>|>([\s\S]*?)<\/PackageReference>)/gi;
  for (const m of body.matchAll(ref)) {
    const attrs = m[1]!;
    const name = /\bInclude\s*=\s*"([^"]+)"/i.exec(attrs)?.[1];
    if (!name || !NUGET_NAME.test(name)) continue;
    const version =
      /\bVersion\s*=\s*"([^"]+)"/i.exec(attrs)?.[1] ??
      (m[3] ? /<Version>\s*([^<]+?)\s*<\/Version>/i.exec(m[3])?.[1] : undefined);
    out.push({ ecosystem: "nuget", package: name.toLowerCase(), version: cleanVersion(version) });
  }
  return out;
}

const PARSERS: Record<ManifestKind, (text: string) => Omit<Finding, "manifest">[]> = {
  "package.json": parsePackageJson,
  "pom.xml": parsePom,
  gradle: parseGradle,
  requirements: parseRequirements,
  pyproject: parsePyproject,
  "go.mod": parseGoMod,
  dockerfile: parseDockerfile,
  csproj: parseCsproj,
};

/** Parses one manifest. Unknown paths, oversized text and malformed content yield no findings. */
export function parseManifest(path: string, text: string): Finding[] {
  const kind = manifestKind(path);
  if (!kind || text.length > MANIFEST_LIMITS.fileBytes) return [];
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const f of PARSERS[kind](text)) {
    const key = `${f.ecosystem}|${f.package}`;
    if (seen.has(key) || f.package.length > 214) continue;
    seen.add(key);
    out.push({ ...f, package: f.package.toLowerCase(), manifest: path });
  }
  return out;
}

/** Merges findings from several manifests of one repository, capped for storage. */
export function mergeFindings(lists: readonly Finding[][]): {
  findings: Finding[];
  truncated: boolean;
} {
  const seen = new Set<string>();
  const findings: Finding[] = [];
  let truncated = false;
  for (const list of lists)
    for (const f of list) {
      const key = `${f.ecosystem}|${f.package}|${f.manifest}`;
      if (seen.has(key)) continue;
      if (findings.length >= MANIFEST_LIMITS.findingsPerRepo) {
        truncated = true;
        continue;
      }
      seen.add(key);
      findings.push(f);
    }
  return { findings, truncated };
}
