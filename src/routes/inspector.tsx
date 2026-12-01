import { guardFeatureRoute } from "@/lib/feature-provider";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, FileDown, ScanSearch, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n, type UiText } from "@/lib/i18n";
import { RINGS } from "@/lib/radar-types";
import { ringCounts, toggleIn } from "@/lib/analyze";
import { AnalyzeCard, AnalyzePage, Kpi, RingPill } from "@/components/analyze/AnalyzePage";
import {
  matchDependencies,
  parseManifest,
  type Match,
  type Verdict,
} from "@/lib/dependency-inspector";

export const Route = createFileRoute("/inspector")({
  staticData: { sitemap: true },
  beforeLoad: () => guardFeatureRoute("inspector"),
  head: () => ({
    meta: [
      { title: "Dependency Inspector — Tech Radar" },
      {
        name: "description",
        content:
          "Paste your project's package file to see which technologies are adopted, on hold or under assessment.",
      },
      { property: "og:title", content: "Dependency Inspector — Tech Radar" },
      {
        property: "og:description",
        content:
          "Check package.json, requirements.txt, pom.xml or build.gradle against the technology radar.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: InspectorPage,
});

const VERDICTS: { v: Verdict; label: UiText }[] = [
  { v: "hold", label: "On hold" },
  { v: "review", label: "Trial / Assess" },
  { v: "adopt", label: "Adopted" },
  { v: "unknown", label: "Not on radar" },
];

const EXAMPLES: { file: string; label: UiText }[] = [
  { file: "package.json", label: "Web portal (JavaScript)" },
  { file: "requirements.txt", label: "Data platform (Python)" },
  { file: "pom.xml", label: "Payments API (Java)" },
];

function InspectorPage() {
  const { t, tx } = useI18n();
  const { items } = useRadarStore();
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ eco: string; matches: Match[] } | null>(null);
  const [err, setErr] = useState("");
  const [drag, setDrag] = useState(false);
  const [q, setQ] = useState("");
  const [verdicts, setVerdicts] = useState<Verdict[]>([]);

  // Parsing and matching run entirely in this browser tab; the file is never uploaded.
  const run = () => {
    setErr("");
    const r = parseManifest(text);
    if (!r.deps.length) {
      setResult(null);
      return setErr(
        tx(
          "No packages found. Check that this is a package.json, requirements.txt, pom.xml or build.gradle file.",
        ),
      );
    }
    setResult({ eco: r.ecosystem, matches: matchDependencies(r.deps, items) });
    setQ("");
    setVerdicts([]);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size >= 500_000)
      return setErr(tx("That file is larger than 500 KB. Paste the dependency section instead."));
    setErr("");
    setText(await f.text());
  };
  const counts = useMemo(() => {
    const c = { hold: 0, review: 0, adopt: 0, unknown: 0 } as Record<Verdict, number>;
    const rings = ringCounts((result?.matches ?? []).flatMap((m) => (m.item ? [m.item] : [])));
    for (const m of result?.matches ?? []) c[m.verdict]++;
    return { ...c, rings };
  }, [result]);
  const needle = q.trim().toLowerCase();
  const rows = (result?.matches ?? []).filter(
    (m) =>
      (!verdicts.length || verdicts.includes(m.verdict)) &&
      (!needle ||
        m.dep.name.toLowerCase().includes(needle) ||
        (m.item?.name ?? "").toLowerCase().includes(needle)),
  );
  const holds = (result?.matches ?? []).filter((m) => m.verdict === "hold");

  return (
    <AnalyzePage
      path="/inspector"
      title={tx("Inspector")}
      description={tx(
        "Check a project's package file against the radar. The file stays in your browser.",
      )}
      width="max-w-6xl"
      actions={
        result ? (
          <Button variant="outline" size="sm" onClick={() => setResult(null)}>
            <ArrowLeft className="size-4" /> {tx("Check another file")}
          </Button>
        ) : undefined
      }
    >
      <ol className="flex items-center gap-2 text-sm" aria-label={tx("Steps")}>
        {(["Add a package file", "Review results"] as const).map((label, n) => {
          const active = (result ? 1 : 0) === n;
          return (
            <li key={label} className="flex items-center gap-2">
              <span
                className={`grid size-6 place-items-center rounded-full text-xs font-semibold ${active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}
              >
                {n + 1}
              </span>
              <span className={active ? "font-medium text-foreground" : "text-muted-foreground"}>
                {tx(label)}
              </span>
              {n === 0 && <span className="mx-1 h-px w-8 bg-border" aria-hidden="true" />}
            </li>
          );
        })}
      </ol>

      {!result ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <AnalyzeCard>
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                void onFile(e.dataTransfer.files?.[0]);
              }}
              className={`flex cursor-pointer flex-col items-center gap-1 rounded-lg border-2 border-dashed px-4 py-6 text-center transition-colors ${drag ? "border-primary bg-primary/5" : "border-border hover:bg-accent/40"}`}
            >
              <Upload className="size-6 text-muted-foreground" aria-hidden="true" />
              <span className="text-sm font-medium text-foreground">
                {tx("Drop a file here or choose one")}
              </span>
              <span className="text-xs text-muted-foreground">
                package.json · requirements.txt · pom.xml · build.gradle ({tx("under 500 KB")})
              </span>
              <input
                type="file"
                accept=".json,.txt,.xml,.gradle,.kts"
                className="sr-only"
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
            </label>
            <label
              className="mt-4 block text-sm font-medium text-foreground"
              htmlFor="inspector-text"
            >
              {tx("Or paste the contents")}
            </label>
            <textarea
              id="inspector-text"
              dir="ltr"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={10}
              placeholder="package.json · requirements.txt · pom.xml · build.gradle"
              className="mt-1 w-full rounded-md border border-input bg-background p-3 font-mono text-xs text-foreground"
            />
            {err && (
              <p role="alert" className="mt-2 text-sm text-destructive">
                {err}
              </p>
            )}
            <Button className="mt-3" onClick={run} disabled={!text.trim()}>
              <ScanSearch className="size-4" /> {tx("Check against the radar")}
            </Button>
          </AnalyzeCard>
          <AnalyzeCard
            title={tx("Try an example")}
            description={tx("Load a sample, or download it to try uploading.")}
          >
            <ul className="space-y-2">
              {EXAMPLES.map((ex) => (
                <li
                  key={ex.file}
                  className="flex flex-col gap-1 rounded-md border border-border p-2"
                >
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const r = await fetch(`/examples/${ex.file}`);
                      if (r.ok) {
                        setText(await r.text());
                        setResult(null);
                        setErr("");
                      }
                    }}
                  >
                    {tx(ex.label)}
                  </Button>
                  <a
                    href={`/examples/${ex.file}`}
                    download
                    className="inline-flex items-center gap-1 text-xs text-primary underline-offset-2 hover:underline"
                  >
                    <FileDown className="size-3" aria-hidden="true" />{" "}
                    {tx("Download {file}", { file: ex.file })}
                  </a>
                </li>
              ))}
            </ul>
          </AnalyzeCard>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {tx("{eco} file · {n} packages", { eco: result.eco, n: result.matches.length })}
          </p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" role="list">
            <Kpi label={tx("On radar")} value={result.matches.length - counts.unknown} />
            {RINGS.map((r) => (
              <Kpi key={r} label={t(`ring.${r}` as never)} value={counts.rings[r]} tone={r} />
            ))}
            <Kpi label={tx("Not on radar")} value={counts.unknown} />
          </div>

          {holds.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/50 bg-destructive/5 p-4 text-sm"
            >
              <p className="flex items-center gap-2 font-semibold text-foreground">
                <AlertTriangle className="size-4 text-destructive" aria-hidden="true" />
                {holds.length === 1
                  ? tx("1 package is on hold")
                  : tx("{n} packages are on hold", { n: holds.length })}
              </p>
              <p className="mt-1 text-muted-foreground">
                {tx(
                  "Avoid these in new work and plan a replacement. Use the recommended alternative where one is set, or ask the architecture team.",
                )}
              </p>
              <ul className="mt-2 space-y-1">
                {holds.map(({ dep, item }) => (
                  <li key={dep.name} className="text-foreground">
                    <code dir="ltr">{dep.name}</code> → {tx("alternative:")}{" "}
                    <b>{item?.recommendedAlternative?.trim() || tx("not set on the radar")}</b>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <AnalyzeCard
            title={tx("Packages")}
            description={tx("{n} of {total} shown", {
              n: rows.length,
              total: result.matches.length,
            })}
          >
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={tx("Search packages")}
                aria-label={tx("Search packages")}
                className="h-10 min-w-52 flex-1 rounded-md border border-input bg-background px-3 text-sm text-foreground"
              />
              {VERDICTS.map((v) => (
                <button
                  key={v.v}
                  type="button"
                  aria-pressed={verdicts.includes(v.v)}
                  onClick={() => setVerdicts((p) => toggleIn(p, v.v))}
                  className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs ${verdicts.includes(v.v) ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:bg-accent"}`}
                >
                  {tx(v.label)} <span className="tabular-nums opacity-70">{counts[v.v]}</span>
                </button>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="table-stack w-full text-sm sm:min-w-[560px]">
                <thead>
                  <tr className="border-b border-border text-start text-xs text-muted-foreground">
                    <th scope="col" className="p-2 text-start font-medium">
                      {tx("Package")}
                    </th>
                    <th scope="col" className="p-2 text-start font-medium">
                      {tx("Version")}
                    </th>
                    <th scope="col" className="p-2 text-start font-medium">
                      {t("radar")}
                    </th>
                    <th scope="col" className="p-2 text-start font-medium">
                      {tx("Guidance")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ dep, item, verdict }) => (
                    <tr key={dep.name} className="border-b border-border/60 align-top">
                      <td className="p-2" dir="ltr">
                        <code className="break-all font-medium text-foreground">{dep.name}</code>
                      </td>
                      <td className="p-2 text-xs text-muted-foreground" dir="ltr">
                        {dep.version}
                      </td>
                      <td className="p-2">
                        {item ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <RingPill ring={item.ring} />
                            <Link
                              to="/tech/$itemId"
                              params={{ itemId: item.id }}
                              className="text-primary hover:underline"
                            >
                              {item.name ?? ""}
                            </Link>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            {tx("Not on radar")}
                          </span>
                        )}
                      </td>
                      <td className="p-2 text-xs text-foreground">
                        {verdict === "hold" &&
                          tx("On hold — use {alt}.", {
                            alt:
                              item?.recommendedAlternative?.trim() || tx("an approved alternative"),
                          })}
                        {verdict === "review" &&
                          tx("Experimental — needs architecture approval before use.")}
                        {verdict === "adopt" && tx("Meets the organisation's standards.")}
                        {verdict === "unknown" && (
                          <Button asChild size="sm" variant="outline">
                            <Link to="/requests" search={{ name: dep.name }}>
                              {tx("Request technology")}
                            </Link>
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && (
                <p className="p-4 text-center text-sm text-muted-foreground">
                  {tx("No packages match.")}
                </p>
              )}
            </div>
          </AnalyzeCard>
        </>
      )}
    </AnalyzePage>
  );
}
