import { useCallback, useEffect, useRef, useState } from "react";
import { X, Volume2, VolumeX } from "lucide-react";
import { MEDIA } from "@/lib/media";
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
import { loadViewer } from "./archy-viewer";
import { applyArchyPalette } from "./archy-palette";
import { ARCHY_MUTE_KEY, createArchyCleanup, voiceAllowed } from "./archy-voice";
import { useI18n } from "@/lib/i18n";

type Props = { open: boolean; onToggle: () => void };

/**
 * Loaded from a self-hosted copy in public/ instead of imported from node_modules: bundling
 * the package would place its custom-element registration in the server bundle, where
 * HTMLElement does not exist and every page fails to render. Public files cannot be
 * imported, so it is attached as a module script tag carrying the page nonce, which the
 * strict content-security policy accepts. Refresh the file from the viewer package's
 * dist/model-viewer.min.js copy under node_modules.
 */
function hasWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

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

/** Floating 3D mascot that opens the existing assistant panel. */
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
  const [mode, setMode] = useState<"still" | "3d">("still");
  const [loaded, setLoaded] = useState(false);
  const [anim, setAnim] = useState("Idle");
  const [bubble, setBubble] = useState("");
  const [typed, setTyped] = useState(0);
  const [sparkle, setSparkle] = useState(0);
  const [tilt, setTilt] = useState(false);
  const viewerRef = useRef<HTMLElement | null>(null);
  const welcomeRef = useRef(false);
  const want3dRef = useRef(false);
  const greetRef = useRef<() => void>(() => undefined);
  const [reducedMotion, setReducedMotion] = useState(false);
  const reducedRef = useRef(false);

  // Follow reduced-motion changes made while Archy is on screen: drop the 3D viewer, stop speech,
  // and suppress typewriter, tilt and sparkles. Turning it off again takes effect on the next visit.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      reducedRef.current = mq.matches;
      setReducedMotion(mq.matches);
      if (!mq.matches) return;
      want3dRef.current = false;
      hush();
      speechCleanup.current.clear();
      setTilt(false);
      setSparkle(0);
      setAnim("Idle");
      setLoaded(false);
      setMode("still");
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  // Load the 3D viewer only after the page has settled, never during SSR.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !hasWebGL()) return;
    want3dRef.current = true;
    let cancelled = false;
    let idleId: number | undefined;
    let fallback: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      loadViewer()
        // Reduced motion may switch on while the viewer script is still loading.
        .then(() => {
          if (!cancelled && !reducedRef.current && want3dRef.current) setMode("3d");
        })
        .catch(() => {
          want3dRef.current = false;
          if (!cancelled) greetRef.current();
        });
    };
    const idle = () => {
      const ric = (window as Window & { requestIdleCallback?: (cb: () => void) => number })
        .requestIdleCallback;
      if (ric) idleId = ric(start);
      else fallback = setTimeout(start, 1500);
    };
    // The ~3 MB 3D model waits for the visitor's first interaction (the still portrait shows
    // meanwhile); phones and data-saver mode keep the still portrait only.
    const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
      ?.saveData;
    if (saveData || window.matchMedia("(max-width: 639px)").matches) {
      want3dRef.current = false;
      return;
    }
    const events = ["pointerdown", "keydown", "scroll", "pointermove"] as const;
    const first = () => {
      events.forEach((e) => window.removeEventListener(e, first));
      idle();
    };
    events.forEach((e) => window.addEventListener(e, first, { once: true, passive: true }));
    return () => {
      cancelled = true;
      clearTimeout(fallback);
      if (idleId !== undefined) window.cancelIdleCallback?.(idleId);
      events.forEach((e) => window.removeEventListener(e, first));
    };
  }, []);

  const dismiss = useCallback(() => {
    welcomeRef.current = false;
    speechCleanup.current.clear();
    setBubble("");
    hush();
  }, []);

  const greet = useCallback(() => {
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

  greetRef.current = greet;

  // Still mode (reduced motion / no WebGL): greet with the bubble on mount.
  useEffect(() => {
    const t = setTimeout(() => {
      if (!want3dRef.current) greet();
    }, 2500);
    return () => clearTimeout(t);
  }, [mode, loaded, greet]);

  // Wire model-viewer events.
  useEffect(() => {
    const el = viewerRef.current;
    if (mode !== "3d" || !el) return;
    const onLoad = () => {
      applyArchyPalette(el);
      setLoaded(true);
      let first = false;
      try {
        first = !window.sessionStorage.getItem("archy_welcomed_v1");
      } catch {
        first = false;
      }
      if (first) {
        setAnim("Wave");
        greet();
      }
    };
    const onError = () => {
      if (!want3dRef.current) return;
      want3dRef.current = false;
      setMode("still");
      greet();
    };
    el.addEventListener("load", onLoad);
    el.addEventListener("error", onError);
    return () => {
      el.removeEventListener("load", onLoad);
      el.removeEventListener("error", onError);
    };
  }, [mode, greet]);

  // Re-tint when the site theme or light/dark mode changes while Archy is on screen.
  useEffect(() => {
    if (mode !== "3d" || !loaded) return;
    const obs = new MutationObserver(() => applyArchyPalette(viewerRef.current));
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-design-theme", "data-color-theme"],
    });
    return () => obs.disconnect();
  }, [mode, loaded]);

  // Thinking loops until the answer is ready; other clips play a set number of times, then Idle.
  useEffect(() => {
    if (anim === "Idle") return;
    const el = viewerRef.current as (HTMLElement & { play?: (o?: object) => void }) | null;
    if (anim === "Think") {
      el?.play?.();
      return;
    }
    const move = ARCHY_MOVES[anim as ArchyMove];
    el?.play?.({ repetitions: move?.repetitions ?? 1 });
    const back = () => setAnim("Idle");
    el?.addEventListener("finished", back);
    const t = setTimeout(back, move ? move.ms : anim === "Wave" ? WAVE_FALLBACK_MS : 2300);
    return () => {
      clearTimeout(t);
      el?.removeEventListener("finished", back);
    };
  }, [anim]);

  useEffect(() => {
    if (anim !== "Idle") return;
    const el = viewerRef.current as (HTMLElement & { play?: () => void }) | null;
    el?.play?.();
  }, [anim, loaded]);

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

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const loadedRef = useRef(loaded);
  loadedRef.current = loaded;

  // Thinking while the assistant prepares an answer; one-off reactions sent by other pages.
  useEffect(() => {
    const onMood = (e: Event) => {
      const detail = (e as CustomEvent<{ thinking?: boolean; move?: ArchyReaction }>).detail;
      if (detail?.move) {
        if (reducedRef.current) return;
        if (detail.move === "Hop") setSparkle((n) => n + 1);
        if (modeRef.current === "3d" && loadedRef.current)
          setAnim((a) => (a === "Idle" ? detail.move! : a));
        else {
          setTilt(true);
          setTimeout(() => setTilt(false), 1200);
        }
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

  // After a quiet spell: a little move (study, exercise, sport) with the 3D model, else a tilt.
  // Never under reduced motion; never while the panel is open or a clip is playing.
  const idleCount = useRef(0);
  const animRef = useRef(anim);
  animRef.current = anim;
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    if (reducedMotion) return;
    let inner: ReturnType<typeof setTimeout> | undefined;
    let t = setTimeout(function cue() {
      if (mode === "3d" && loaded && animRef.current === "Idle" && !openRef.current) {
        setAnim(idleMove(idleCount.current++));
      } else {
        setTilt(true);
        inner = setTimeout(() => setTilt(false), 1200);
      }
      t = setTimeout(cue, 22000);
    }, 22000);
    return () => {
      clearTimeout(t);
      clearTimeout(inner);
    };
  }, [reducedMotion, mode, loaded]);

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
    if (!open) {
      if (mode === "3d" && loaded) setAnim("Hop");
      if (!reducedRef.current) setSparkle((n) => n + 1);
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
        className={`archy-body relative block cursor-pointer rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${tilt ? "archy-tilt" : ""}`}
      >
        <span aria-hidden="true" className="archy-halo" />
        <div className="archy-float relative size-full">
          <img
            src={MEDIA.archyHero}
            alt=""
            draggable={false}
            className={`absolute inset-0 m-auto size-[72%] rounded-full border border-border bg-card object-cover shadow-lg transition-opacity duration-500 ${mode === "3d" && loaded ? "opacity-0" : "opacity-100"}`}
          />
          {mode === "3d" && (
            <model-viewer
              ref={viewerRef}
              src={MEDIA.archyModel}
              animation-name={anim}
              autoplay=""
              interaction-prompt="none"
              shadow-intensity="0"
              exposure="1.15"
              camera-orbit="30deg 72deg auto"
              disable-zoom=""
              disable-pan=""
              aria-hidden="true"
              className={`archy-viewer absolute inset-0 size-full transition-opacity duration-500 ${loaded ? "opacity-100" : "opacity-0"}`}
            />
          )}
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
