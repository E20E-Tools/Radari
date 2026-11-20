import { useEffect, useState, type RefObject } from "react";

type Device = "desktop" | "tablet" | "mobile";

/** Fits the preview to the canvas width; moved unchanged from HomePageBuilder. */
export function useCanvasZoom(
  canvasRef: RefObject<HTMLElement | null>,
  device: Device,
  panel: string,
) {
  const [zoom, setZoom] = useState(75);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const fit = () =>
      setZoom(
        Math.max(
          25,
          Math.min(
            100,
            Math.floor(
              ((canvas.clientWidth - 16) /
                (device === "desktop" ? 1100 : device === "tablet" ? 768 : 375)) *
                100,
            ),
          ),
        ),
      );
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [canvasRef, device, panel]);
  return [zoom, setZoom] as const;
}

/** Browser leave warning while the layout has unsaved changes. */
export function useBeforeUnloadGuard(dirty: boolean) {
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty]);
}
