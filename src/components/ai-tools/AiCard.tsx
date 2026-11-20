import type { ReactNode } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";

/** One look for every AI helper: title, why, a single action, and the advisory result. */
export function AiCard({
  title,
  description,
  action,
  onRun,
  busy,
  error,
  children,
  compact = false,
}: {
  title: string;
  description?: string;
  action: string;
  onRun: () => void;
  busy: boolean;
  error?: string;
  children?: ReactNode;
  compact?: boolean;
}) {
  const { tx } = useI18n();
  return (
    <section
      aria-label={title}
      className={`rounded-xl border border-primary/25 bg-primary/[0.04] ${compact ? "p-3" : "p-4"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Sparkles className="size-4 text-primary" aria-hidden="true" />
            {title}
          </h3>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        <Button type="button" size="sm" variant="outline" onClick={onRun} disabled={busy}>
          {busy ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
          ) : (
            <Sparkles className="size-4" aria-hidden />
          )}
          {busy ? tx("Working…") : action}
        </Button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {children && <div className="mt-3 space-y-2 text-sm">{children}</div>}
      {children && (
        <p className="mt-3 text-[11px] text-muted-foreground">
          {tx("AI suggestion — check it before you use it. Nothing is saved automatically.")}
        </p>
      )}
    </section>
  );
}

export function BulletList({ items, empty }: { items: string[]; empty?: string }) {
  if (!items.length) return empty ? <p className="text-muted-foreground">{empty}</p> : null;
  return (
    <ul className="list-disc space-y-1 ps-5">
      {items.map((x, i) => (
        <li key={i}>{x}</li>
      ))}
    </ul>
  );
}
