import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { useFeatures } from "@/lib/feature-provider";
import { useI18n } from "@/lib/i18n";
import { radarTourSteps, TOUR_KEY, TOUR_REPLAY_EVENT } from "@/lib/radar-tour";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";
import { useMyServiceLevels } from "@/lib/perm-services";
import { isPathDenied } from "@/lib/perm-matrix";

/** Mounted only inside the rendered radar, never the entry/sign-in experience. */
export function RadarTour() {
  const features = useFeatures();
  const { user } = useAuth();
  const { tx } = useI18n();
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const nextRef = useRef<HTMLButtonElement>(null);
  const key = `${TOUR_KEY}:${user?.id ?? "guest"}`;
  const levels = useMyServiceLevels();
  const steps = useMemo(() => {
    const flags = { ...features.flags };
    for (const [key, path] of [
      ["requests", "/requests"],
      ["ai_assistant", "/ai-suggest"],
      ["technologies_list", "/technologies"],
    ]) {
      if (key && path && isPathDenied(path, levels))
        flags[key] = { key, enabled: false, audience: "everyone" };
    }
    return radarTourSteps(features.role, flags);
  }, [features.role, features.flags, levels, "en"]);
  const step = steps[Math.min(index, steps.length - 1)];
  const allowed = features.ready && features.allowed("first_visit_tour");
  useEffect(() => {
    if (!allowed) return;
    let done = false;
    try {
      done = localStorage.getItem(TOUR_KEY) === "done";
    } catch {
      /* storage unavailable: still skippable */
    }
    const timer = window.setTimeout(() => {
      let replay = false;
      try {
        replay = sessionStorage.getItem(TOUR_REPLAY_EVENT) === "1";
        sessionStorage.removeItem(TOUR_REPLAY_EVENT);
      } catch {
        /* optional replay persistence */
      }
      if (!done || replay) {
        setIndex(0);
        setOpen(true);
      }
    }, 350);
    const replay = () => {
      setIndex(0);
      setOpen(true);
    };
    window.addEventListener(TOUR_REPLAY_EVENT, replay);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(TOUR_REPLAY_EVENT, replay);
    };
  }, [allowed, key]);
  useEffect(() => {
    if (!open || !step?.target) return;
    const target = document.querySelector<HTMLElement>(step.target);
    if (!target || target.getBoundingClientRect().width === 0) return;
    target.classList.add("ring-4", "ring-primary", "ring-offset-2", "ring-offset-background");
    target.scrollIntoView({ block: "nearest", behavior: "instant" });
    return () =>
      target.classList.remove("ring-4", "ring-primary", "ring-offset-2", "ring-offset-background");
  }, [open, step]);
  useEffect(() => {
    if (open) nextRef.current?.focus();
  }, [open, index]);
  function finish() {
    try {
      localStorage.setItem(key, "done");
      localStorage.setItem(TOUR_KEY, "done");
    } catch {
      /* no account or site writes */
    }
    setOpen(false);
  }
  if (!allowed || !step) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) finish();
      }}
    >
      <DialogContent
        dir={"ltr"}
        className="max-w-[min(28rem,calc(100vw-2rem))] rounded-lg motion-reduce:animate-none"
        onEscapeKeyDown={finish}
      >
        <DialogHeader>
          <p aria-live="polite" aria-atomic="true" className="text-xs text-muted-foreground">
            {tx("Step {n} of {total}", { n: index + 1, total: steps.length })}
          </p>
          <DialogTitle>{step.title}</DialogTitle>
          <DialogDescription className="leading-relaxed">{step.text}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" onClick={finish}>
            {tx("Skip tour")}
          </Button>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={index === 0}
              onClick={() => setIndex((n) => Math.max(0, n - 1))}
            >
              {tx("Back")}
            </Button>
            <Button
              ref={nextRef}
              onClick={() => (index === steps.length - 1 ? finish() : setIndex((n) => n + 1))}
            >
              {index === steps.length - 1 ? tx("Finish") : tx("Next")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
