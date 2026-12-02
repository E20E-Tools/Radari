import { ChevronRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useId, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { AlertTriangle, ChevronDown } from "lucide-react";

/** Shared Settings building blocks so every section uses one layout. */
export function SettingsCard({
  title,
  description,
  children,
  icon: Icon,
  actions,
  headingId,
  id,
  layout = "rows",
  collapsed,
  onToggle,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  /** Small icon before the title. */
  icon?: (p: { className?: string; "aria-hidden"?: boolean | "true" }) => ReactNode;
  /** Header controls (refresh, export, status badge), shown at the end of the title line. */
  actions?: ReactNode;
  headingId?: string;
  id?: string;
  /** "rows": divided SettingRows. "stack": free content with even spacing. */
  layout?: "rows" | "stack";
  /** With onToggle the title becomes a disclosure button and `collapsed` hides the body. */
  collapsed?: boolean | undefined;
  onToggle?: (() => void) | undefined;
}) {
  const autoId = useId();
  const hid = headingId ?? autoId;
  return (
    <section
      id={id}
      aria-labelledby={hid}
      data-settings-card=""
      className="min-w-0 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-ss-card sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            id={hid}
            tabIndex={-1}
            className="flex outline-none focus-visible:ring-2 focus-visible:ring-ring items-center gap-2 font-display text-base font-semibold text-foreground"
          >
            {onToggle ? (
              <button
                type="button"
                aria-expanded={!collapsed}
                aria-controls={`${hid}-body`}
                onClick={onToggle}
                className="-m-1 flex min-h-8 items-center gap-2 rounded-md p-1 text-start pointer-coarse:min-h-11 hover:text-primary focus-visible:outline-2 focus-visible:outline-ring"
              >
                <ChevronRight
                  className={`size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none ${collapsed ? "" : "rotate-90"}`}
                  aria-hidden="true"
                />
                {Icon && <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                {title}
              </button>
            ) : (
              <>
                {Icon && <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                {title}
              </>
            )}
          </h3>
          {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div
        id={`${hid}-body`}
        hidden={Boolean(onToggle && collapsed)}
        className={layout === "rows" ? "mt-4 divide-y divide-border" : "mt-4 space-y-4"}
      >
        {children}
      </div>
    </section>
  );
}

/** A titled group inside a card (replaces ad-hoc h3 sub-headings). */
export function SettingsSubheading({ children }: { children: ReactNode }) {
  return <h4 className="pt-2 text-sm font-semibold text-foreground first:pt-0">{children}</h4>;
}

/** Label and explanation at the start, control at the end. `wide` gives text fields room. */
export function SettingRow({
  label,
  hint,
  htmlFor,
  children,
  wide,
}: {
  label: ReactNode;
  hint?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      data-setting-row=""
      className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
    >
      <div className={`min-w-0 ${wide ? "sm:w-2/5 sm:shrink-0" : ""}`}>
        {htmlFor ? (
          <label htmlFor={htmlFor} className="text-sm font-medium text-foreground">
            {label}
          </label>
        ) : (
          <span className="text-sm font-medium text-foreground">{label}</span>
        )}
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <div className={wide ? "min-w-0 sm:flex-1" : "shrink-0"}>{children}</div>
    </div>
  );
}

/** Shared input look for SettingRow controls. */
export const settingsInput =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60";

/** Search, filters and buttons above a table inside a SettingsCard. */
export function SettingsToolbar({ children, label }: { children: ReactNode; label?: string }) {
  const { tx } = useI18n();
  return (
    <div
      role="toolbar"
      aria-label={label ?? tx("Table tools")}
      data-settings-toolbar=""
      className="flex flex-wrap items-center gap-2 pb-3"
    >
      {children}
    </div>
  );
}

/** Save button row at the end of a card whose section saves on its own. */
export function SettingsActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center justify-end gap-2 pt-3">{children}</div>;
}

/** Collapsible "Advanced" area: shown only when asked for. */
export function AdvancedSettings({
  children,
  label = "Advanced",
}: {
  children: ReactNode;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-xl border border-dashed border-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-center justify-between px-4 text-sm font-medium text-foreground"
      >
        {label}
        <ChevronDown
          className={`size-4 transition-transform ${open ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </button>
      {open && <div className="space-y-4 border-t border-border p-4">{children}</div>}
    </div>
  );
}

/** Irreversible or risky actions, kept apart at the bottom of a section. */
export function DangerZone({
  children,
  description,
}: {
  children: ReactNode;
  description?: string;
}) {
  const { tx } = useI18n();
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="rounded-xl border border-destructive/50 bg-destructive/5 p-4 sm:p-5"
    >
      <h3 id={id} className="flex items-center gap-2 text-base font-semibold text-destructive">
        <AlertTriangle className="size-4" aria-hidden="true" /> {tx("Danger zone")}
      </h3>
      {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-4 space-y-3">{children}</div>
    </section>
  );
}

/** A card that opens another page (status pages, committee, requests). */
export function SettingsLinkCard({
  to,
  icon: Icon,
  title,
  text,
  status,
  cta = "Open",
}: {
  to: "/security" | "/monitoring" | "/dependency-monitoring";
  icon: (p: { className?: string; "aria-hidden"?: boolean | "true" }) => ReactNode;
  title: string;
  text: string;
  status?: string | null;
  cta?: string;
}) {
  return (
    <Link
      to={to}
      className="group flex min-h-32 flex-col gap-2 rounded-xl border border-border bg-card p-4 text-card-foreground shadow-ss-card transition-colors hover:border-primary focus-visible:outline-2 sm:p-5"
    >
      <span className="flex items-center gap-2 font-display text-base font-semibold text-foreground">
        <Icon className="size-5 text-primary" aria-hidden="true" />
        {title}
      </span>
      <span className="text-sm text-muted-foreground">{text}</span>
      {status && <span className="text-xs font-medium text-foreground">{status}</span>}
      <span className="mt-auto inline-flex items-center gap-1 text-sm font-medium text-primary">
        {cta} <ArrowRight className="size-4" aria-hidden="true" />
      </span>
    </Link>
  );
}
