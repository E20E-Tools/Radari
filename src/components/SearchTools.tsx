import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useFeature } from "@/lib/feature-provider";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Bookmark, QrCode, X } from "lucide-react";
import { useI18n, type Tr } from "@/lib/i18n";

const CHANGED_EVENT = "tech-radar.saved-searches-changed";

export interface SavedSearch {
  name: string;
  q: string;
  section: string;
}
const KEY = "tech-radar.saved-searches.v1";

function load(): SavedSearch[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.name === "string").slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveCurrent(tr: Tr, current: { q: string; section: string }) {
  const name = window
    .prompt(tr("Name this search"), current.q || tr("Search"))
    ?.trim()
    .slice(0, 60);
  if (!name) return;
  const next = [{ name, ...current }, ...load().filter((s) => s.name !== name)].slice(0, 20);
  localStorage.setItem(KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

export function SaveSearchMenuItem({ current }: { current: { q: string; section: string } }) {
  const { tx } = useI18n();
  return (
    <DropdownMenuItem onSelect={() => saveCurrent(tx, current)}>
      <Bookmark className="me-2 size-4" />
      {tx("Save this search")}
    </DropdownMenuItem>
  );
}

export function SavedSearches({
  current,
  onApply,
  chipsOnly = false,
}: {
  current: { q: string; section: string };
  onApply: (s: SavedSearch) => void;
  chipsOnly?: boolean;
}) {
  const [list, setList] = useState<SavedSearch[]>([]);
  const { tx } = useI18n();
  useEffect(() => {
    const refresh = () => setList(load());
    refresh();
    window.addEventListener(CHANGED_EVENT, refresh);
    return () => window.removeEventListener(CHANGED_EVENT, refresh);
  }, []);
  const persist = (l: SavedSearch[]) => {
    setList(l);
    localStorage.setItem(KEY, JSON.stringify(l));
  };
  if (chipsOnly && list.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {!chipsOnly && (
        <Button variant="outline" size="sm" onClick={() => saveCurrent(tx, current)} type="button">
          <Bookmark className="me-1 inline size-3" />
          {tx("Save this search")}
        </Button>
      )}
      {list.map((s) => (
        <span key={s.name} className="inline-flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => onApply(s)} type="button">
            {s.name}
          </Button>
          <Button
            variant="destructive"
            size="icon-sm"
            onClick={() => persist(list.filter((x) => x.name !== s.name))}
            aria-label={tx("Delete {name}", { name: s.name })}
            type="button"
          >
            <X className="size-3" />
          </Button>
        </span>
      ))}
    </div>
  );
}

export function QrShare({ asMenuItem = false }: { asMenuItem?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  const { allowed } = useFeature("qr_share");
  const { tx } = useI18n();
  const open = async () =>
    setSrc(await QRCode.toDataURL(window.location.href, { margin: 1, width: 220 }));
  if (!allowed) return null;
  return (
    <>
      {asMenuItem ? (
        <DropdownMenuItem onSelect={() => void open()}>
          <QrCode className="me-2 size-4" />
          {tx("QR code")}
        </DropdownMenuItem>
      ) : (
        <Button variant="outline" size="sm" onClick={() => void open()} type="button">
          <QrCode className="me-1 inline size-3" />
          {tx("QR code")}
        </Button>
      )}
      <Dialog
        open={Boolean(src)}
        onOpenChange={(open) => {
          if (!open) setSrc(null);
        }}
      >
        <DialogContent className="max-w-sm" aria-describedby={undefined}>
          <DialogTitle>{tx("QR code for this search link")}</DialogTitle>
          {src && (
            <img
              src={src}
              alt={tx("QR code for this search link")}
              className="mx-auto rounded bg-background"
              width={220}
              height={220}
            />
          )}
          <div className="flex flex-wrap justify-center gap-2">
            {src && (
              <Button asChild variant="outline" size="sm">
                <a href={src} download="tech-radar-qr.png">
                  {tx("Download")}
                </a>
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => setSrc(null)}>
              {tx("Close")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
