import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type WheelEvent,
} from "react";
import { Download, Maximize, Minus, Plus, Scan } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { download } from "./diagram-render";

const MIN = 0.1;
const MAX = 8;
const clamp = (z: number) => Math.min(MAX, Math.max(MIN, z));
const touchBtn = "pointer-coarse:min-h-11 pointer-coarse:min-w-11";

/**
 * Full-screen viewer for one rendered diagram: fit, actual size, zoom (wheel, buttons, pinch,
 * + - 0 1 keys), drag or arrow keys to pan, and SVG / PNG downloads. Shows a pre-drawn image.
 */
export function DiagramViewer({
  open,
  onOpenChange,
  title,
  description,
  svgUrl,
  pngUrl,
  alt,
  fileName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  svgUrl: string;
  pngUrl?: string | undefined;
  alt: string;
  fileName: string;
}) {
  const { tx } = useI18n();
  const stage = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLImageElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);

  const natural = useCallback(() => {
    const el = content.current;
    return { w: el?.naturalWidth || 1, h: el?.naturalHeight || 1 };
  }, []);

  const fit = useCallback(() => {
    const s = stage.current;
    if (!s) return;
    const { w, h } = natural();
    const z = clamp(Math.min((s.clientWidth - 32) / w, (s.clientHeight - 32) / h, 1));
    setZoom(z);
    setPan({ x: (s.clientWidth - w * z) / 2, y: (s.clientHeight - h * z) / 2 });
  }, [natural]);

  const actual = () => {
    setZoom(1);
    setPan({ x: 16, y: 16 });
  };
  const zoomBy = (factor: number, cx?: number, cy?: number) => {
    const s = stage.current;
    const x = cx ?? (s ? s.clientWidth / 2 : 0);
    const y = cy ?? (s ? s.clientHeight / 2 : 0);
    setZoom((z) => {
      const next = clamp(z * factor);
      setPan((p) => ({ x: x - ((x - p.x) * next) / z, y: y - ((y - p.y) * next) / z }));
      return next;
    });
  };

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(id);
  }, [open, svgUrl, fit]);

  const onKey = (e: React.KeyboardEvent) => {
    const step = 60;
    const keys: Record<string, () => void> = {
      "+": () => zoomBy(1.25),
      "=": () => zoomBy(1.25),
      "-": () => zoomBy(0.8),
      "0": fit,
      "1": actual,
      ArrowLeft: () => setPan((p) => ({ ...p, x: p.x + step })),
      ArrowRight: () => setPan((p) => ({ ...p, x: p.x - step })),
      ArrowUp: () => setPan((p) => ({ ...p, y: p.y + step })),
      ArrowDown: () => setPan((p) => ({ ...p, y: p.y - step })),
    };
    const run = keys[e.key];
    if (run) {
      e.preventDefault();
      run();
    }
  };
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current) {
        const r = e.currentTarget.getBoundingClientRect();
        zoomBy(d / pinch.current, (a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top);
      }
      pinch.current = d;
      return;
    }
    setPan((p) => ({ x: p.x + e.clientX - prev.x, y: p.y + e.clientY - prev.y }));
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[92dvh] w-[96vw] max-w-[96vw] flex-col gap-3 p-4 sm:max-w-[96vw]">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div
          className="flex flex-wrap items-center gap-2"
          role="toolbar"
          aria-label={tx("Diagram view")}
        >
          <Button variant="outline" size="sm" className={touchBtn} onClick={fit}>
            <Scan aria-hidden="true" />
            {tx("Fit")}
          </Button>
          <Button variant="outline" size="sm" className={touchBtn} onClick={actual}>
            <Maximize aria-hidden="true" />
            {tx("Actual size")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={touchBtn}
            onClick={() => zoomBy(0.8)}
            aria-label={tx("Zoom out")}
          >
            <Minus aria-hidden="true" />
          </Button>
          <span
            className="min-w-14 text-center text-sm tabular-nums text-muted-foreground"
            aria-live="polite"
          >
            {Math.round(zoom * 100)}%
          </span>
          <Button
            variant="outline"
            size="sm"
            className={touchBtn}
            onClick={() => zoomBy(1.25)}
            aria-label={tx("Zoom in")}
          >
            <Plus aria-hidden="true" />
          </Button>
          <span className="ms-auto flex gap-2">
            <Button
              variant="outline"
              size="sm"
              className={touchBtn}
              onClick={() => download(svgUrl, `${fileName}.svg`)}
            >
              <Download aria-hidden="true" />
              SVG
            </Button>
            {pngUrl && (
              <Button
                variant="outline"
                size="sm"
                className={touchBtn}
                onClick={() => download(pngUrl, `${fileName}.png`)}
              >
                <Download aria-hidden="true" />
                PNG
              </Button>
            )}
          </span>
        </div>
        <div
          ref={stage}
          role="group"
          aria-label={tx(
            "{title}. Drag or use the arrow keys to move; + and - zoom, 0 fits, 1 shows actual size.",
            {
              title,
            },
          )}
          tabIndex={0}
          onKeyDown={onKey}
          onWheel={onWheel}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden rounded-lg border border-border bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
        >
          <img
            ref={content}
            src={svgUrl}
            alt={alt}
            draggable={false}
            onLoad={fit}
            className="absolute start-0 top-0 block max-w-none origin-top-left select-none bg-white"
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
          />
        </div>
      </DialogContent>
    </Dialog>
  );
}
