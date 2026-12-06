/**
 * Component map: a static, read-only graph of the app's own modules (src/, tests excluded) for
 * Settings -> System health -> Component map. Modelled on codeflow (github.com/braedonsaunders/codeflow,
 * MIT): a file dependency graph, "blast radius" (what a change affects) and import cycles. codeflow
 * resolves `@/` with a path heuristic and runs in a browser; this analyser uses the repository's own
 * TypeScript compiler and tsconfig, so aliases, `?url`/`?raw` assets, dynamic `import()` and
 * type-only imports are told apart, and nothing leaves the build.
 *
 * Runs at build time only (vite.config.ts -> `virtual:code-map`, server environment). The output holds
 * paths, names and counts: no source text, no comments, no string values other than route paths,
 * exported server-function names and table/function names that exist in the schema snapshot.
 */
import {
  appendFileSync,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, sep, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import {
  importCycles,
  indexCodeMap,
  rankByImpact,
  summarize,
  type CodeMap,
  type CodeMapSummary,
  type CodeModule,
  type ModuleKind,
} from "../src/lib/code-map.shared";

const SOURCE = /\.(ts|tsx)$/;
const SKIP = /\.(test|spec)\.(ts|tsx)$|\.d\.ts$/;
const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
/** Server-function names and route paths are code identifiers; anything else is dropped. */
const EXPORT_NAME = /^[A-Za-z_$][\w$]{0,80}$/;
const ROUTE_PATH = /^\/[\w$./[\]-]{0,120}$/;

const toPosix = (p: string) => p.split(sep).join("/");

function listSources(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
      listSources(full, out);
    } else if (SOURCE.test(entry.name) && !SKIP.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

/** Table, view and function names in schema public, from the current-schema test snapshot. */
export function schemaNames(sql: string): { relations: Set<string>; functions: Set<string> } {
  const relations = new Set<string>();
  const functions = new Set<string>();
  const rel =
    /CREATE (?:UNLOGGED )?(?:TABLE|VIEW|MATERIALIZED VIEW) public\.("?)([a-z_][a-z0-9_]*)\1/g;
  const fn = /CREATE (?:OR REPLACE )?FUNCTION public\.("?)([a-z_][a-z0-9_]*)\1\s*\(/g;
  for (const m of sql.matchAll(rel)) relations.add(m[2]!);
  for (const m of sql.matchAll(fn)) functions.add(m[2]!);
  return { relations, functions };
}

export function moduleKind(path: string): ModuleKind {
  const base = path.slice(path.lastIndexOf("/") + 1);
  if (path.startsWith("routes/")) return "route";
  if (/\.functions\.tsx?$/.test(base)) return "server-functions";
  if (/\.server\.tsx?$/.test(base) || path === "server.ts" || path.includes("/server/"))
    return "server";
  if (path.startsWith("hooks/") || /^use[A-Z-]/.test(base)) return "hook";
  if (path.startsWith("integrations/")) return "integration";
  if (base.endsWith(".tsx")) return "component";
  return "module";
}

/** Folder of a module relative to src/ ("." for files directly in src/). */
export function moduleArea(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "." : path.slice(0, i);
}

/** "@scope/name/sub" -> "@scope/name"; "name/sub" -> "name". Node built-ins are not packages. */
export function packageName(spec: string): string | null {
  if (spec.startsWith("node:") || spec.startsWith("virtual:") || spec.startsWith("bun:"))
    return null;
  const parts = spec.split("/");
  const name = spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]!;
  return /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name) ? name : null;
}

interface RawImport {
  spec: string;
  dynamic: boolean;
  typeOnly: boolean;
}

interface FileFacts {
  imports: RawImport[];
  serverFns: string[];
  route: string | null;
  tables: string[];
  rpcs: string[];
}

const hasExport = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

function callsIdentifier(node: ts.Node, name: string): boolean {
  let found = false;
  const visit = (n: ts.Node) => {
    if (found) return;
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) {
      found = true;
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

const literal = (n: ts.Node | undefined) =>
  n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null;

/** Reads one file's imports and the few named facts the map shows. Never keeps source text. */
export function readFacts(fileName: string, text: string): FileFacts {
  const sf = ts.createSourceFile(
    fileName,
    text,
    ts.ScriptTarget.Latest,
    false,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const facts: FileFacts = { imports: [], serverFns: [], route: null, tables: [], rpcs: [] };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const spec = literal(node.moduleSpecifier);
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const allTypeNames =
        !!clause &&
        !clause.name &&
        !!named &&
        ts.isNamedImports(named) &&
        named.elements.length > 0 &&
        named.elements.every((e) => e.isTypeOnly);
      if (spec)
        facts.imports.push({
          spec,
          dynamic: false,
          typeOnly: !!clause && (clause.isTypeOnly || allTypeNames),
        });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const spec = literal(node.moduleSpecifier);
      if (spec) facts.imports.push({ spec, dynamic: false, typeOnly: node.isTypeOnly });
    } else if (ts.isImportTypeNode(node)) {
      const arg = node.argument;
      const spec = ts.isLiteralTypeNode(arg) ? literal(arg.literal) : null;
      if (spec) facts.imports.push({ spec, dynamic: false, typeOnly: true });
    } else if (ts.isCallExpression(node)) {
      const first = node.arguments[0];
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const spec = literal(first);
        if (spec) facts.imports.push({ spec, dynamic: true, typeOnly: false });
      } else if (ts.isIdentifier(node.expression) && node.expression.text === "createFileRoute") {
        const path = literal(first);
        if (path && ROUTE_PATH.test(path)) facts.route = path;
      } else if (ts.isPropertyAccessExpression(node.expression)) {
        const method = node.expression.name.text;
        const name = literal(first);
        if (name && IDENT.test(name)) {
          if (method === "from") facts.tables.push(name);
          else if (method === "rpc") facts.rpcs.push(name);
        }
      }
    } else if (ts.isVariableStatement(node) && hasExport(node)) {
      for (const d of node.declarationList.declarations) {
        if (
          ts.isIdentifier(d.name) &&
          EXPORT_NAME.test(d.name.text) &&
          d.initializer &&
          callsIdentifier(d.initializer, "createServerFn")
        )
          facts.serverFns.push(d.name.text);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return facts;
}

const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

/**
 * Resolves a relative or tsconfig-`paths` import to a path relative to src/, or null for anything
 * else (packages, built-ins). Uses the project's own tsconfig `paths`, like the bundler does.
 */
export function makeResolver(root: string, srcDir: string) {
  const config = ts.readConfigFile(join(root, "tsconfig.json"), ts.sys.readFile).config ?? {};
  const paths: Record<string, string[]> = config?.compilerOptions?.paths ?? {};
  const aliases = Object.entries(paths)
    .filter(([key, targets]) => key.endsWith("/*") && targets[0]?.endsWith("/*"))
    .map(([key, targets]) => ({
      prefix: key.slice(0, -1),
      dir: join(root, targets[0]!.slice(0, -1)),
    }));
  const exists = new Map<string, boolean>();
  const isFile = (p: string) => {
    let hit = exists.get(p);
    if (hit === undefined) {
      hit = existsSync(p) && statSync(p).isFile();
      exists.set(p, hit);
    }
    return hit;
  };
  return (spec: string, fromFile: string): string | null => {
    let base: string | null = null;
    if (spec.startsWith("./") || spec.startsWith("../")) base = join(dirname(fromFile), spec);
    else
      for (const a of aliases)
        if (spec.startsWith(a.prefix)) {
          base = join(a.dir, spec.slice(a.prefix.length));
          break;
        }
    if (base === null) return null;
    for (const ext of EXTENSIONS) {
      const candidate = base + ext;
      if (SOURCE.test(candidate) && isFile(candidate)) return toPosix(relative(srcDir, candidate));
    }
    // A non-code file (asset, stylesheet) or something outside src/: not a module link.
    return "";
  };
}

const isBare = (spec: string) => !spec.startsWith(".") && !spec.startsWith("/");

const uniqSorted = (xs: Iterable<string>) => [...new Set(xs)].sort();

/** Builds the component map of `<root>/src`. Deterministic: same tree, same output. */
export function analyzeCodeMap(root: string): CodeMap {
  const srcDir = join(root, "src");
  const resolve = makeResolver(root, srcDir);
  const schemaFile = join(root, "supabase", "tests", "schema-current.sql");
  const schema = existsSync(schemaFile)
    ? schemaNames(readFileSync(schemaFile, "utf8"))
    : { relations: new Set<string>(), functions: new Set<string>() };

  const files = listSources(srcDir).sort();
  const index = new Map<string, number>();
  const rel = files.map((f) => toPosix(relative(srcDir, f)));
  rel.forEach((p, i) => index.set(p, i));

  const modules: CodeModule[] = [];
  const links = new Map<string, number>();
  files.forEach((file, i) => {
    const text = readFileSync(file, "utf8");
    const facts = readFacts(file, text);
    const packages: string[] = [];
    for (const imp of facts.imports) {
      const spec = imp.spec.split("?")[0]!;
      if (!spec) continue;
      const target = resolve(spec, file);
      const to = target === null ? undefined : index.get(target);
      if (to !== undefined) {
        if (to === i) continue;
        const key = `${i}>${to}`;
        const flags = (imp.dynamic ? 1 : 0) | (imp.typeOnly ? 2 : 0);
        // Several imports of one file: the link is static if any is, and runtime if any is.
        const prev = links.get(key);
        links.set(key, prev === undefined ? flags : prev & flags);
      } else if (target === null && isBare(spec)) {
        const name = packageName(spec);
        if (name) packages.push(name);
      }
    }
    const path = rel[i]!;
    const kind = facts.serverFns.length ? "server-functions" : moduleKind(path);
    const mod: CodeModule = {
      path,
      area: moduleArea(path),
      kind,
      lines: text.split("\n").length,
    };
    if (facts.route && kind === "route") mod.route = facts.route;
    if (facts.serverFns.length) mod.serverFns = uniqSorted(facts.serverFns);
    const tables = uniqSorted(facts.tables.filter((t) => schema.relations.has(t)));
    if (tables.length) mod.tables = tables;
    const rpcs = uniqSorted(facts.rpcs.filter((r) => schema.functions.has(r)));
    if (rpcs.length) mod.rpcs = rpcs;
    if (packages.length) mod.packages = uniqSorted(packages);
    modules.push(mod);
  });

  const linkList = [...links.entries()]
    .map(([key, flags]) => {
      const [from, to] = key.split(">").map(Number) as [number, number];
      return [from, to, flags] as [number, number, number];
    })
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return { version: 1, modules, links: linkList };
}

/** Vite plugin: `virtual:code-map` for the server build only. The browser bundle refuses it. */
export function codeMapPlugin(root: string) {
  const id = "virtual:code-map";
  const resolved = "\0" + id;
  return {
    name: "radar:code-map",
    resolveId(source: string) {
      return source === id ? resolved : undefined;
    },
    load(this: { environment?: { name?: string } }, loaded: string) {
      if (loaded !== resolved) return undefined;
      if (this.environment?.name === "client")
        throw new Error("virtual:code-map is server-only and must never reach the browser bundle");
      return `export default ${JSON.stringify(analyzeCodeMap(root))};`;
    },
  };
}

export interface CodeMapDiff {
  before: CodeMapSummary | null;
  after: CodeMapSummary;
  added: string[];
  removed: string[];
  newCycles: string[][];
  top: { path: string; affected: number; direct: number }[];
}

/** What changed between two maps (the previous run's artifact and today's). */
export function diffCodeMaps(prev: CodeMap | null, next: CodeMap): CodeMapDiff {
  const nextIx = indexCodeMap(next);
  const cycleKeys = (map: CodeMap) => {
    const ix = indexCodeMap(map);
    return importCycles(ix).map((c) => c.map((i) => map.modules[i]!.path));
  };
  const before = new Set(prev?.modules.map((m) => m.path) ?? []);
  const after = new Set(next.modules.map((m) => m.path));
  const oldCycles = new Set(prev ? cycleKeys(prev).map((c) => c.join("|")) : []);
  return {
    before: prev ? summarize(indexCodeMap(prev)) : null,
    after: summarize(nextIx),
    added: prev ? [...after].filter((p) => !before.has(p)).sort() : [],
    removed: prev ? [...before].filter((p) => !after.has(p)).sort() : [],
    newCycles: cycleKeys(next).filter((c) => !oldCycles.has(c.join("|"))),
    top: rankByImpact(nextIx)
      .slice(0, 10)
      .map((r) => ({ path: next.modules[r.index]!.path, affected: r.affected, direct: r.direct })),
  };
}

const LIST_LIMIT = 40;
const list = (xs: string[]) =>
  xs
    .slice(0, LIST_LIMIT)
    .map((x) => `- \`src/${x}\``)
    .concat(xs.length > LIST_LIMIT ? [`- and ${xs.length - LIST_LIMIT} more`] : [])
    .join("\n");

/** Markdown for the GitHub job summary. Paths and counts only. */
export function diffMarkdown(d: CodeMapDiff, commit: string | null): string {
  const rows: [string, keyof CodeMapSummary][] = [
    ["Files", "modules"],
    ["Import links", "links"],
    ["Folders", "areas"],
    ["Routes", "routes"],
    ["Server functions", "serverFns"],
    ["Tables used", "tables"],
    ["Outside packages", "packages"],
    ["Import cycles", "cycles"],
  ];
  const out = [
    `## Component map${commit ? ` (commit \`${commit.slice(0, 7)}\`)` : ""}`,
    "",
    d.before ? "| | Previous run | Today | Change |" : "| | Today |",
    d.before ? "|---|---:|---:|---:|" : "|---|---:|",
    ...rows.map(([label, key]) => {
      if (!d.before) return `| ${label} | ${d.after[key]} |`;
      const delta = d.after[key] - d.before[key];
      return `| ${label} | ${d.before[key]} | ${d.after[key]} | ${delta > 0 ? "+" : ""}${delta || "0"} |`;
    }),
    "",
  ];
  if (!d.before) out.push("No previous run to compare with.", "");
  if (d.added.length) out.push(`### Files added (${d.added.length})`, "", list(d.added), "");
  if (d.removed.length)
    out.push(`### Files removed (${d.removed.length})`, "", list(d.removed), "");
  if (d.newCycles.length)
    out.push(
      `### New import cycles (${d.newCycles.length})`,
      "",
      ...d.newCycles.map((c) => `- ${c.map((p) => `\`src/${p}\``).join(" → ")}`),
      "",
    );
  out.push(
    "### Most depended-on files",
    "",
    "| File | Files affected | Direct importers |",
    "|---|---:|---:|",
    ...d.top.map((t) => `| \`src/${t.path}\` | ${t.affected} | ${t.direct} |`),
    "",
  );
  return out.join("\n");
}

/**
 * `bun scripts/code-map.ts [--out map.json] [--compare previous.json] [--summary file.md]`
 * Prints counts; optionally writes the map, and a markdown comparison with an earlier map
 * (the daily workflow, .github/workflows/component-map.yml). Never reads or writes anything else.
 */
if (import.meta.main) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const arg = (name: string) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? (process.argv[i + 1] ?? null) : null;
  };
  const started = Date.now();
  const map = analyzeCodeMap(root);
  const json = JSON.stringify(map);
  console.log(
    `${map.modules.length} modules, ${map.links.length} links, ${(json.length / 1024).toFixed(0)} KB, ${Date.now() - started} ms`,
  );
  const out = arg("--out");
  if (out) writeFileSync(out, json);
  const summary = arg("--summary");
  if (summary) {
    const compare = arg("--compare");
    let prev: CodeMap | null = null;
    if (compare && existsSync(compare)) {
      try {
        const parsed = JSON.parse(readFileSync(compare, "utf8")) as CodeMap;
        if (parsed?.version === 1 && Array.isArray(parsed.modules)) prev = parsed;
      } catch {
        console.log("Previous map unreadable; comparing with nothing.");
      }
    }
    const commit = process.env["GITHUB_SHA"] ?? null;
    appendFileSync(summary, diffMarkdown(diffCodeMaps(prev, map), commit) + "\n");
  }
}
