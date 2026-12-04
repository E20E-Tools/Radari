import { useCallback, useEffect, useRef, useState } from "react";
import { X, Volume2, VolumeX } from "lucide-react";
import archyPortrait from "@/assets/archy/archy.webp";
import {
  ARCHY_HELLO,
  ARCHY_OPEN_LABEL,
  BUBBLE_MS,
  WAVE_FALLBACK_MS,
  ARCHY_MOOD_EVENT,
  ARCHY_MOVES,
  claimWelcome,
  idleMove,
  archyReact,
  pageMove,
  type ArchyMove,
  type ArchyReaction,
} from "./archy-greeting";
import { useRouterState } from "@tanstack/react-router";

import { Button } from "@/components/ui/button";
import { ARCHY_MUTE_KEY, createArchyCleanup, voiceAllowed } from "./archy-voice";
import { useI18n } from "@/lib/i18n";

type Props = { open: boolean; onToggle: () => void };

function speak(text: string): boolean {
  let muted = true;
  try {
    muted = localStorage.getItem(ARCHY_MUTE_KEY) === "1";
  } catch {
    /* voice fails quiet */
  }
  const focused = !!document.activeElement?.closest("[data-assistant-panel], .archy-dock");
  if (!voiceAllowed(muted, window.matchMedia("(prefers-reduced-motion: reduce)").matches, focused))
    return false;
  const synth = typeof window !== "undefined" ? window.speechSynthesis : undefined;
  if (!synth) return false;
  try {
    const voices = synth.getVoices();
    if (!voices.length) return false;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = 1.05;
    u.pitch = 1.15;
    const v = voices.find((x) => x.lang.toLowerCase().startsWith("en"));
    // No Arabic voice installed: keep the written greeting only rather than mispronounce it.

    if (v && typeof SpeechSynthesisVoice !== "undefined" && v instanceof SpeechSynthesisVoice)
      u.voice = v;
    synth.cancel();
    synth.speak(u);
    return true;
  } catch {
    return false;
  }
}

function hush() {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    /* ignore */
  }
}

/** Floating guide that opens the existing assistant panel. */
export function ArchyGuide({ open, onToggle }: Props) {
  const { tx } = useI18n();
  const hello = tx(ARCHY_HELLO);
  const helloRef = useRef({ text: hello });
  helloRef.current = { text: hello };
  const [muted, setMuted] = useState(false);
  const speechCleanup = useRef(createArchyCleanup());
  useEffect(() => {
    try {
      setMuted(localStorage.getItem(ARCHY_MUTE_KEY) === "1");
    } catch {
      setMuted(true);
    }
    const cleanup = speechCleanup.current;
    const focus = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target.closest("[data-assistant-panel], .archy-dock"))
        hush();
    };
    document.addEventListener("focusin", focus);
    return () => {
      welcomeRef.current = false;
      cleanup.clear();
      document.removeEventListener("focusin", focus);
      hush();
    };
  }, []);
  const [anim, setAnim] = useState("Idle");
  const [bubble, setBubble] = useState("");
  const [typed, setTyped] = useState(0);
  const [sparkle, setSparkle] = useState(0);
  const welcomeRef = useRef(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const reducedRef = useRef(false);

  // Follow reduced-motion changes while the guide is on screen.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      reducedRef.current = mq.matches;
      setReducedMotion(mq.matches);
      if (!mq.matches) return;
      hush();
      speechCleanup.current.clear();
      setSparkle(0);
      setAnim("Idle");
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const dismiss = useCallback(() => {
    welcomeRef.current = false;
    speechCleanup.current.clear();
    setBubble("");
    hush();
  }, []);

  const greet = useCallback(() => {
    // On phones the greeting bubble would cover the page's filters; Archy stays one tap away.
    if (window.matchMedia?.("(max-width: 639px)").matches) return;
    let store: Storage | null = null;
    try {
      store = window.sessionStorage;
    } catch {
      store = null;
    }
    if (!claimWelcome(store)) return;
    welcomeRef.current = true;
    const { text } = helloRef.current;
    setBubble(text);
    setTyped(0);
    // Browsers may block speech until the first interaction: if it hasn't
    // started shortly after, try once more on the first pointerdown.
    const started = speak(text);
    const speechTimer = setTimeout(() => {
      if (!welcomeRef.current) return;
      let speaking = false;
      try {
        speaking =
          started && !!(window.speechSynthesis?.speaking || window.speechSynthesis?.pending);
      } catch {
        speaking = false;
      }
      if (speaking) return;
      const retry = () => {
        if (welcomeRef.current) speak(text);
      };
      window.addEventListener("pointerdown", retry, { once: true, capture: true });
      speechCleanup.current.add(() => window.removeEventListener("pointerdown", retry, true));
    }, 600);
    speechCleanup.current.add(() => clearTimeout(speechTimer));
  }, []);

  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => {
      greet();
      if (!reducedRef.current && welcomeRef.current) setAnim("Wave");
    }, 2500);
    return () => clearTimeout(timer);
  }, [greet, open]);

  useEffect(() => {
    if (anim === "Idle" || anim === "Think") return;
    const move = ARCHY_MOVES[anim as ArchyMove];
    const timer = setTimeout(
      () => setAnim("Idle"),
      move?.ms ?? (anim === "Wave" ? WAVE_FALLBACK_MS : 2300),
    );
    return () => clearTimeout(timer);
  }, [anim]);

  // Typewriter + auto-dismiss.
  useEffect(() => {
    if (!bubble) return;
    if (reducedMotion) {
      if (typed < bubble.length) setTyped(bubble.length);
      return undefined;
    }
    if (typed < bubble.length) {
      const t = setTimeout(() => setTyped((n) => n + 1), 28);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [bubble, typed, reducedMotion]);
  useEffect(() => {
    if (!bubble) return;
    const t = setTimeout(dismiss, BUBBLE_MS);
    return () => clearTimeout(t);
  }, [bubble, dismiss]);

  // Thinking while the assistant prepares an answer; one-off reactions sent by other pages.
  useEffect(() => {
    const onMood = (e: Event) => {
      const detail = (e as CustomEvent<{ thinking?: boolean; move?: ArchyReaction }>).detail;
      if (detail?.move) {
        if (reducedRef.current) return;
        if (detail.move === "Hop") setSparkle((n) => n + 1);
        setAnim((a) => (a === "Idle" ? detail.move! : a));
        return;
      }
      const thinking = !!detail?.thinking;
      setAnim((a) => (thinking ? "Think" : a === "Think" ? "Idle" : a));
    };
    window.addEventListener(ARCHY_MOOD_EVENT, onMood);
    return () => window.removeEventListener(ARCHY_MOOD_EVENT, onMood);
  }, []);

  // Pages with a fitting move (reports → Study, team dashboard → Exercise), once per visit.
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  useEffect(() => {
    const move = pageMove(pathname);
    if (!move) return;
    const t = setTimeout(() => archyReact(move), 1500);
    return () => clearTimeout(t);
  }, [pathname]);

  // Rotate through quiet-period reactions while the launcher is visible and idle.
  const idleCount = useRef(0);
  const animRef = useRef(anim);
  animRef.current = anim;
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (reducedMotion) return;
    const timer = setInterval(() => {
      if (animRef.current === "Idle" && !openRef.current) setAnim(idleMove(idleCount.current++));
    }, 22000);
    return () => clearInterval(timer);
  }, [reducedMotion]);

  useEffect(() => {
    if (open) dismiss();
  }, [open, dismiss]);

  // Phones: Archy steps aside while the page scrolls, and comes back a moment after it stops.
  const [scrolling, setScrolling] = useState(false);
  useEffect(() => {
    if (!window.matchMedia("(max-width: 639px)").matches) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      setScrolling(true);
      clearTimeout(timer);
      timer = setTimeout(() => setScrolling(false), 700);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      clearTimeout(timer);
    };
  }, []);

  const activate = () => {
    welcomeRef.current = false;
    speechCleanup.current.clear();
    hush();
    setBubble("");
    if (!open && !reducedRef.current) {
      setAnim("Hop");
      setSparkle((n) => n + 1);
    }
    onToggle();
  };

  return (
    <div
      className="archy-dock fixed z-40"
      data-scrolling={scrolling && !open ? "true" : undefined}
      style={{ insetInlineEnd: 20 }}
    >
      {bubble && (
        <div className="archy-bubble absolute bottom-full end-0 mb-2 grid w-64 min-w-[14rem] max-w-[calc(100vw-2.5rem)] grid-cols-[minmax(0,1fr)_1.75rem] gap-x-2 rounded-xl border border-border bg-card p-3 text-sm text-card-foreground shadow-md">
          <Button
            variant="ghost"
            type="button"
            className="row-span-2 h-auto min-w-0 justify-start whitespace-normal break-words p-0 text-start leading-relaxed"
            onClick={activate}
          >
            {bubble.slice(0, typed)}
          </Button>
          <Button
            variant="ghost"
            type="button"
            aria-label={tx("Dismiss greeting")}
            onClick={dismiss}
            className="size-7 shrink-0 p-0 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 shrink-0"
            aria-label={muted ? tx("Unmute Archy voice") : tx("Mute Archy voice")}
            title={muted ? tx("Unmute Archy voice") : tx("Mute Archy voice")}
            aria-pressed={muted}
            onPointerDown={(e) => {
              e.stopPropagation();
              hush();
              speechCleanup.current.clear();
            }}
            onClick={() => {
              const next = !muted;
              setMuted(next);
              hush();
              speechCleanup.current.clear();
              try {
                localStorage.setItem(ARCHY_MUTE_KEY, next ? "1" : "0");
              } catch {
                /* no persistence available */
              }
            }}
          >
            {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
          </Button>
        </div>
      )}
      <div
        role="button"
        tabIndex={0}
        aria-label={open ? tx("Close Archy, the radar assistant") : tx(ARCHY_OPEN_LABEL)}
        aria-expanded={open}
        onClick={activate}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            activate();
          }
        }}
        className={`archy-body relative block cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background`}
      >
        <span aria-hidden="true" className="archy-halo" />
        <div className="archy-float relative size-full">
          <img
            src={archyPortrait}
            alt=""
            draggable={false}
            data-move={anim}
            className="archy-portrait absolute inset-0 m-auto size-[88%] object-contain drop-shadow-md"
          />
        </div>
        {sparkle > 0 && (
          <span key={sparkle} aria-hidden="true" className="archy-sparkles pointer-events-none">
            <i>✦</i>
            <i>✦</i>
            <i>✦</i>
          </span>
        )}
      </div>
    </div>
  );
}
