import { useI18n } from "@/lib/i18n";
import { Info } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { aboutInfo } from "@/lib/about-app";
import { isValidLogoValue } from "@/lib/brand-logo";
import type { RadarSettings } from "@/lib/radar-types";

export function AboutAppDialog({
  open,
  onOpenChange,
  settings,
  returnFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  settings: RadarSettings;
  returnFocus?: () => void;
}) {
  const { tx } = useI18n();
  const info = aboutInfo(settings);
  const updates = info.updates
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const title = settings.title || tx("Technology Radar");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-lg [overflow-wrap:anywhere]"
        dir="ltr"
        onCloseAutoFocus={(event) => {
          if (returnFocus) {
            event.preventDefault();
            returnFocus();
          }
        }}
      >
        <div className="flex items-center gap-4 pe-6">
          {settings.logo && isValidLogoValue(settings.logo) ? (
            <img
              src={settings.logo}
              alt={`${title} logo`}
              className="h-16 w-20 shrink-0 object-contain"
            />
          ) : (
            <Info className="size-10 shrink-0 text-primary" aria-hidden />
          )}
          <div className="min-w-0">
            <DialogTitle className="break-words leading-snug">
              {tx("About {title}", { title })}
            </DialogTitle>
            <DialogDescription className="mt-1 break-words">
              {tx("Version {v}", { v: info.version || tx("not specified") })}
            </DialogDescription>
          </div>
        </div>
        <section className="border-t border-border pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {tx("Developers")}
          </h3>
          <p className="mt-2 whitespace-pre-line break-words text-sm">
            {info.developers || tx("Not specified")}
          </p>
        </section>
        <section className="border-t border-border pt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {tx("Latest updates")}
          </h3>
          {updates.length ? (
            <ul className="mt-3 list-disc space-y-2 ps-5 text-sm leading-relaxed">
              {updates.map((update, index) => (
                <li key={index} className="break-words">
                  {update}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted-foreground">{tx("No update notes published.")}</p>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
