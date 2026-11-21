import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { OPEN_PALETTE_EVENT, SHORTCUTS, isTypingTarget, shortcutFor } from "@/lib/shortcuts";

/** Keyboard shortcuts for the whole site; "?" lists them. */
export function KeyboardShortcuts() {
  const { tx, tl } = useI18n();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const prev = useRef<{ key: string; at: number } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (isTypingTarget(e.target) || document.querySelector("[role=dialog][data-state=open]"))
        return;
      const last = prev.current && Date.now() - prev.current.at < 1200 ? prev.current.key : null;
      const action = shortcutFor(e.key, last);
      prev.current = { key: e.key.toLowerCase(), at: Date.now() };
      if (!action) return;
      e.preventDefault();
      prev.current = null;
      if (action.kind === "help") setOpen(true);
      else if (action.kind === "search") window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));
      else void navigate({ to: action.to as never, search: (action.search ?? {}) as never });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navigate]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tx("Keyboard shortcuts")}</DialogTitle>
          <DialogDescription>
            {tx("They work anywhere except while you type in a field.")}
          </DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {SHORTCUTS.map((s) => (
            <div key={s.keys} className="contents">
              <dt>
                {s.keys.split(" ").map((k, i) => (
                  <kbd
                    key={i}
                    className="me-1 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs"
                  >
                    {k}
                  </kbd>
                ))}
              </dt>
              <dd className="text-muted-foreground">{tl(s.label)}</dd>
            </div>
          ))}
          <div className="contents">
            <dt>
              <kbd className="me-1 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">
                Ctrl
              </kbd>
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-xs">
                K
              </kbd>
            </dt>
            <dd className="text-muted-foreground">{tx("Open search from anywhere")}</dd>
          </div>
        </dl>
      </DialogContent>
    </Dialog>
  );
}
