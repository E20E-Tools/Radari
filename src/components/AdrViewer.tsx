import { lazy, Suspense, useState } from "react";
import { FileText } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fetchAdr } from "@/lib/adr.functions";
import { parseAdrMeta, type AdrStatus } from "@/lib/adr";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";

// Markdown rendering stack loads only when an ADR is actually opened.
const AdrMarkdown = lazy(() =>
  import("@/components/AdrMarkdown").then((m) => ({ default: m.AdrMarkdown })),
);

const STATUS: Record<AdrStatus, { en: string; cls: string }> = {
  proposed: {
    en: "Proposed",
    cls: "border-ring/50 bg-accent text-accent-foreground",
  },
  accepted: { en: "Accepted", cls: "border-primary/50 bg-primary/15 text-primary-ink" },
  superseded: {
    en: "Superseded",
    cls: "border-destructive/50 bg-destructive/10 text-destructive",
  },
  deprecated: {
    en: "Deprecated",
    cls: "border-destructive/50 bg-destructive/10 text-destructive",
  },
  rejected: {
    en: "Rejected",
    cls: "border-destructive/50 bg-destructive/10 text-destructive",
  },
  unknown: {
    en: "Status not stated",
    cls: "border-border text-muted-foreground",
  },
};

const ERR: Record<string, [string]> = {
  not_approved: ["This link is not from an approved repository."],
  forbidden: ["Only radar team members can read ADRs."],
};

/** Button + modal that reads an ADR markdown file from an approved repository. */
export function AdrViewerButton({ url }: { url: string }) {
  const { tx } = useI18n();
  const { hasRole } = useAuth();
  const load = useServerFn(fetchAdr);
  const [open, setOpen] = useState(false);
  const [md, setMd] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!hasRole) return null;

  const show = async () => {
    setOpen(true);
    if (md) return;
    setBusy(true);
    setErr("");
    try {
      const r = await load({ data: { url } });
      if (r.ok) setMd(r.markdown);
      else {
        const e = ERR[r.error];
        setErr(e ? e[0] : tx("Could not load the document."));
      }
    } catch {
      setErr(tx("Could not load the document."));
    }
    setBusy(false);
  };

  const meta = md ? parseAdrMeta(md) : null;
  const st = STATUS[meta?.status ?? "unknown"];
  return (
    <>
      <Button type="button" size="sm" variant="outline" className="mt-2" onClick={show}>
        <FileText /> {tx("View architecture decision (ADR)")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{meta?.title ?? tx("Architecture decision")}</DialogTitle>
            {meta && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                <span className={`rounded-full border px-2.5 py-0.5 font-semibold ${st.cls}`}>
                  {st.en}
                </span>
                {meta.date && (
                  <span className="text-muted-foreground">
                    {tx("Decision date:")} {meta.date}
                  </span>
                )}
              </div>
            )}
          </DialogHeader>
          {busy && <p className="text-sm text-muted-foreground">…</p>}
          {err && (
            <p role="alert" className="text-sm text-destructive">
              {err}
            </p>
          )}
          {md && (
            <Suspense fallback={<p className="text-sm text-muted-foreground">…</p>}>
              <AdrMarkdown markdown={md} />
            </Suspense>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
