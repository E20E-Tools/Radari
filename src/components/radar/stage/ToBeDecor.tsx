import { useMemo, type ReactNode } from "react";
import { useRadarStage, type StageData, type StageDecorProps } from "./stage-context";

function isoDate(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Engineering-drawing title block: drawing name, date, item count, sheet. */
function TitleBlock({ count, inline }: { count: number; inline?: boolean }) {
  const date = useMemo(() => isoDate(new Date()), []);
  const rows: [string, string][] = [
    ["Drawing", "As-Is → To-Be"],
    ["Date", date],
    ["Items", String(count)],
    ["Sheet", "1 / 1 · Rev A"],
  ];
  return (
    <div
      className={`radar-stage-decor tobe-title${inline ? " tobe-title-inline" : ""}`}
      aria-hidden="true"
    >
      {rows.map(([k, v]) => (
        <div key={k} className="tobe-title-row">
          <span className="tobe-title-k">{k}</span>
          <span className="tobe-title-v" dir="auto">
            {v}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Wide stages: the title block sits in the chart's free bottom corner. */
export function ToBeDecor({ layer, blips }: StageDecorProps) {
  const stage = useRadarStage();
  if (layer !== "front" || !stage?.wide) return null;
  return <TitleBlock count={blips.length} />;
}

/** Narrow stages: the title block moves below the radar so it never covers labels. */
export function ToBeOuter({ data, children }: { data: StageData | null; children: ReactNode }) {
  const stage = useRadarStage();
  return (
    <>
      {children}
      {!stage?.wide && <TitleBlock count={data?.blips.length ?? 0} inline />}
    </>
  );
}
