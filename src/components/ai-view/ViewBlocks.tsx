import { Component, lazy, Suspense, type ReactNode } from "react";
import {
  describeBlock,
  type BlockResult,
  type ViewResult,
  type ViewSpec,
} from "@/lib/ai-view-spec";

const ViewChart = lazy(() => import("./view-charts"));

/** Catches a block that fails to render, so the person sees it and cannot pin a broken view. */
export class ViewErrorBoundary extends Component<
  { children: ReactNode; onError?: () => void },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onError?.();
  }
  override render() {
    if (this.state.failed)
      return (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 p-3 text-sm text-destructive"
        >
          {"This view could not be displayed."}
        </p>
      );
    return this.props.children;
  }
}

function DataTable({ block, srOnly }: { block: BlockResult; srOnly?: boolean }) {
  return (
    <div className={srOnly ? "sr-only" : "max-h-96 overflow-auto rounded-md border"}>
      <table className="table-stack w-full text-left text-sm">
        <caption className={srOnly ? "" : "sr-only"}>{block.title}</caption>
        <thead className="sticky top-0 bg-muted text-xs">
          <tr>
            {block.table.headers.map((h) => (
              <th key={h} scope="col" className="px-3 py-2 font-semibold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.table.rows.map((r, i) => (
            <tr key={i} className="border-t">
              {r.map((c, j) => (
                <td
                  key={j}
                  data-label={j > 0 ? block.table.headers[j] : undefined}
                  className="px-3 py-1.5 align-top tabular-nums"
                >
                  {String(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ViewBlock({ block, rule }: { block: BlockResult; rule?: string | undefined }) {
  const empty = block.total === 0;
  const charted = block.display !== "table" && block.display !== "kpi";
  return (
    <figure
      className="min-w-0 rounded-lg border bg-card p-4"
      data-report-visual={charted ? block.title : undefined}
    >
      <figcaption className="mb-2">
        <span className="block text-sm font-semibold">{block.title}</span>
        {rule && <span className="block text-xs text-muted-foreground">{rule}</span>}
      </figcaption>
      {block.display === "kpi" ? (
        <p className="text-3xl font-semibold tabular-nums">{block.total}</p>
      ) : empty ? (
        <p className="text-sm text-muted-foreground">{"No matching rows."}</p>
      ) : charted ? (
        <>
          <div className="h-64 w-full" aria-hidden="true">
            <Suspense
              fallback={
                <div className="h-full animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
              }
            >
              <ViewChart block={block} />
            </Suspense>
          </div>
          <DataTable block={block} srOnly />
        </>
      ) : (
        <DataTable block={block} />
      )}
      {block.truncated && (
        <p className="mt-2 text-xs text-muted-foreground">
          {`Showing the first ${block.table.rows.length} rows only.`}
        </p>
      )}
    </figure>
  );
}

/** All blocks of one built view; KPI tiles sit together in a row above charts and tables. */
export function ViewBlocks({ result, spec }: { result: ViewResult; spec?: ViewSpec }) {
  const rules = spec?.blocks.map(describeBlock) ?? [];
  const entries = result.blocks.map((b, i) => ({ b, rule: rules[i] }));
  const kpis = entries.filter((e) => e.b.display === "kpi");
  const rest = entries.filter((e) => e.b.display !== "kpi");
  return (
    <div className="space-y-3">
      {kpis.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {kpis.map(({ b, rule }, i) => (
            <ViewBlock key={`k${i}`} block={b} rule={rule} />
          ))}
        </div>
      )}
      <div className={`grid gap-3 ${result.kind === "dashboard" ? "lg:grid-cols-2" : ""}`}>
        {rest.map(({ b, rule }, i) => (
          <ViewBlock key={`b${i}`} block={b} rule={rule} />
        ))}
      </div>
    </div>
  );
}
