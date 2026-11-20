/**
 * Inventory of database RPC invocations that bypass the generated schema types. Uses the
 * TypeScript checker: a `.rpc(...)` / `.rpc.call(...)` call is unsafe when its resolved function-name
 * parameter is plain `string` (loose wrapper or cast client), or when its arguments contain
 * `as never` / `as unknown` / `as any`. Calls with a `loose-rpc:` comment on the call line or the
 * two lines above are documented exceptions (staged functions absent from generated types).
 * Usage: bun scripts/rpc-inventory.ts [--verbose]
 */
import ts from "typescript";

const cfgPath = ts.findConfigFile(".", ts.sys.fileExists, "tsconfig.json")!;
const cfg = ts.parseJsonConfigFileContent(
  ts.readConfigFile(cfgPath, ts.sys.readFile).config,
  ts.sys,
  ".",
);
const program = ts.createProgram(cfg.fileNames, { ...cfg.options, noEmit: true });
const checker = program.getTypeChecker();
const unsafe: string[] = [];
const documented: string[] = [];
const CAST = /\bas (never|unknown|any)\b/;

for (const sf of program.getSourceFiles()) {
  const f = sf.fileName.replace(process.cwd() + "/", "");
  if (!f.startsWith("src/") || f.startsWith("src/integrations/") || /\.test\.tsx?$/.test(f))
    continue;
  if (f === "src/lib/typed-rpc.ts") continue;
  const lines = sf.text.split("\n");
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n)) {
      let callee: ts.Expression = n.expression;
      let viaCall = false;
      if (ts.isPropertyAccessExpression(callee) && callee.name.text === "call") {
        callee = callee.expression;
        viaCall = true;
      }
      while (ts.isParenthesizedExpression(callee) || ts.isAsExpression(callee))
        callee = callee.expression;
      const isRpc =
        (ts.isPropertyAccessExpression(callee) && callee.name.text === "rpc") ||
        (ts.isIdentifier(callee) && /^(rpc|permRpc|callRpc|workspaceRpc)$/.test(callee.text));
      if (isRpc) {
        const reasons: string[] = [];
        const sig = checker.getResolvedSignature(n);
        const p = sig?.parameters[viaCall ? 1 : 0];
        if (p) {
          let t = checker.getTypeOfSymbolAtLocation(p, n);
          if (t.flags & ts.TypeFlags.TypeParameter) t = checker.getBaseConstraintOfType(t) ?? t;
          if (t.flags & (ts.TypeFlags.String | ts.TypeFlags.Any | ts.TypeFlags.Unknown))
            reasons.push("loose name type");
        }
        if (/\bas (SupabaseClient|unknown|any|never)\b(?!<)/.test(n.expression.getText(sf)))
          reasons.push("cast receiver");
        if (n.arguments.some((a) => CAST.test(a.getText(sf)))) reasons.push("cast args");
        if (reasons.length) {
          const line = sf.getLineAndCharacterOfPosition(n.getStart()).line;
          const near = lines.slice(Math.max(0, line - 2), line + 1).join("\n");
          const name = n.arguments[viaCall ? 1 : 0]?.getText(sf).replace(/\s+/g, " ").slice(0, 60);
          (/loose-rpc:/.test(near) ? documented : unsafe).push(
            `${f}:${line + 1} ${name} [${reasons.join(", ")}]`,
          );
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
}
console.log(`unsafe: ${unsafe.length}, documented loose: ${documented.length}`);
if (process.argv.includes("--verbose")) {
  for (const u of unsafe) console.log("  UNSAFE", u);
  for (const d of documented) console.log("  LOOSE ", d);
}
