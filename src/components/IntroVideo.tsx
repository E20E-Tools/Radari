import { useState } from "react";
import { useFeature } from "@/lib/feature-provider";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import introVideo from "@/assets/videos/e20e-tech-radar-intro-60s.mp4.asset.json";

/** With `open`/`onOpenChange` the dialog is controlled by a menu item and renders no trigger button. */
export function IntroVideo({
  open: controlled,
  onOpenChange,
}: { open?: boolean; onOpenChange?: (open: boolean) => void } = {}) {
  const [failed, setFailed] = useState(false);
  const [own, setOwn] = useState(false);
  const open = controlled ?? own;
  const setOpen = (v: boolean) => (onOpenChange ? onOpenChange(v) : setOwn(v));
  const { allowed } = useFeature("intro_video");
  if (!allowed) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        setFailed(false);
      }}
    >
      {controlled === undefined && (
        <DialogTrigger asChild>
          <Button
            size="sm"
            className="h-9 shrink-0 gap-1.5 px-2.5 text-xs"
            aria-label={"Watch the introduction"}
            title={"Watch the introduction — 1:00"}
          >
            <Play className="size-3.5" aria-hidden />
            <span className="max-sm:sr-only">{"Intro video"}</span>
          </Button>
        </DialogTrigger>
      )}
      <DialogContent
        className="w-[calc(100%-2rem)] max-w-4xl gap-3 rounded-lg p-3 pt-12 sm:p-5 sm:pt-12"
        aria-describedby={undefined}
        onKeyDownCapture={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
          }
        }}
      >
        <DialogTitle className="text-start">{"Introduction — E20E Tech Radar"}</DialogTitle>
        <video
          aria-label={"Introduction with English narration"}
          className="aspect-video max-h-[70dvh] w-full rounded-md bg-muted object-contain"
          controls
          playsInline
          autoPlay
          preload="metadata"
          onError={() => setFailed(true)}
          onCanPlay={() => setFailed(false)}
        >
          <source src={introVideo.url} type="video/mp4" />
        </video>
        {failed && (
          <a href={introVideo.url} className="text-sm text-primary underline">
            {"Playback unavailable; open the video directly"}
          </a>
        )}
      </DialogContent>
    </Dialog>
  );
}
