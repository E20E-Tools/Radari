import { useEffect } from "react";
import { STACK_MEDIA, labelStackTables } from "@/lib/table-stack";

/**
 * Fills in column names (and explicit table roles) for phone table cards once per frame after
 * the page changes. It works only on phone widths, where the card layout shows the labels;
 * wider screens skip it.
 */
export function TableStackLabels() {
  useEffect(() => {
    const media = window.matchMedia(STACK_MEDIA);
    let frame = 0;
    const run = () => {
      frame = 0;
      if (media.matches) labelStackTables();
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(run);
    };
    const watch = new MutationObserver(schedule);
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    media.addEventListener("change", schedule);
    schedule();
    return () => {
      watch.disconnect();
      media.removeEventListener("change", schedule);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
