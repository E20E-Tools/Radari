import { supabase } from "@/integrations/supabase/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { BoldText } from "@/lib/bold-text";
import {
  ArrowUp,
  CircleDot,
  Settings2,
  Sparkles,
  SquarePen,
  ThumbsUp,
  ThumbsDown,
  Square,
  X,
  MessageCircle,
  BookOpenText,
  PencilLine,
  ExternalLink,
  LayoutDashboard,
} from "lucide-react";
import archyPortrait from "@/assets/archy/archy.webp";
import { proposeRadarChange } from "@/lib/ai-tools.functions";
import { looksLikeChange } from "@/lib/ai-tools";
import { ProposalCard, type Proposal } from "@/components/ai-tools/ProposalCard";
import { searchOfficialDocs, type DocsResult } from "@/lib/ai-docs.functions";
import { aiBuildDashboard, aiBuildReport } from "@/lib/ai-view-builder.functions";
import { guessViewKind, type ViewKind } from "@/lib/ai-view-spec";
import { putViewHandoff } from "@/lib/ai-view-handoff";
import { INCOMPLETE_VIEW_TEXT } from "@/lib/ai-view-rows";
import { useServerFn } from "@tanstack/react-start";
import { streamWithFallback, consumeAssistantStream } from "@/lib/assistant-wire";
import { assistantStarters, nextDailyReset } from "@/lib/assistant-starters";
import {
  ASK_ASSISTANT_EVENT,
  type AskAssistantDetail,
  markAssistantListening,
  takePendingAsk,
} from "@/lib/assistant-prompt";
import { useRadarStore } from "@/lib/radar-store";
import { Link, useLocation } from "@tanstack/react-router";
type BuildCard = { kind: ViewKind; title: string; parts: number; stored: boolean };
import { askAssistant, rateAnswer } from "@/lib/assistant.functions";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { useFeature } from "@/lib/feature-provider";
import { Button } from "@/components/ui/button";
import { AiUsagePolicy } from "@/components/AiUsagePolicy";
import { ArchyGuide } from "@/components/archy/ArchyGuide";
import { ARCHY_MOOD_EVENT } from "@/components/archy/archy-greeting";

import {
  assistantRequestSchema,
  prepareAssistantMessages,
  submitAnswerRating,
} from "@/lib/assistant-request";

type Msg = StoredAssistantMessage;

import {
  historyStore,
  STORAGE_KEY,
  historyPreferenceKey,
  parseHistoryPreference,
  openConversation,
  switchConversation,
  updateConversation,
  persistConversation,
  clearConversation,
  type ConversationState,
  type HistoryPersistence,
  type StoredAssistantMessage,
} from "@/lib/assistant-history";
import type { AssistantPhase } from "@/lib/assistant-wire";

/**
 * Outer shell: auth, route and launcher only. Every per-account value lives in
 * `AssistantConversation`, which is keyed by the history storage key, so an account switch or
 * sign-out unmounts the old conversation before the next render: A's messages, draft, errors,
 * limits and busy state can never render, persist or act under B.
 */
export function AssistantChat() {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  // "Ask Archy" from a technology: open the panel with the question prefilled (never auto-sent).
  const [prefill, setPrefill] = useState<{ question: string; n: number } | null>(null);
  useEffect(() => {
    const onAsk = (e: Event) => {
      const question = (e as CustomEvent<AskAssistantDetail>).detail?.question;
      if (typeof question !== "string" || !question) return;
      setOpen(true);
      setPrefill((p) => ({ question: question.slice(0, 2000), n: (p?.n ?? 0) + 1 }));
    };
    window.addEventListener(ASK_ASSISTANT_EVENT, onAsk);
    markAssistantListening(true);
    // A question asked while this component was still loading.
    const waiting = takePendingAsk();
    if (waiting) {
      setOpen(true);
      setPrefill((p) => ({ question: waiting.slice(0, 2000), n: (p?.n ?? 0) + 1 }));
    }
    return () => {
      markAssistantListening(false);
      window.removeEventListener(ASK_ASSISTANT_EVENT, onAsk);
    };
  }, []);

  useEffect(() => {
    // Remove the legacy shared key and clear this browser's account history on sign-out.
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT") return;
      try {
        for (const k of Object.keys(localStorage))
          if (k.startsWith(`${STORAGE_KEY}:`)) localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // The sign-in screens are the CRT gate: no floating assistant there, so it
  // never sits on top of the "Build with" line at the bottom.
  // AI is for signed-in accounts only: guests never see the assistant button
  // (the server also refuses unauthenticated AI calls).
  if (pathname === "/auth" || loading || !user) return null;
  const userId = user.id;
  return (
    <>
      <ArchyGuide open={open} onToggle={() => setOpen((v) => !v)} />
      <AssistantConversation
        key={historyStore(userId).key}
        userId={userId}
        open={open}
        prefill={prefill}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

function AssistantConversation({
  userId,
  open,
  prefill,
  onClose,
}: {
  userId: string;
  open: boolean;
  prefill: { question: string; n: number } | null;
  onClose: () => void;
}) {
  const { tx, tl, fmtDate } = useI18n();
  const { items, categories } = useRadarStore();
  const starters = useMemo(() => assistantStarters(items, categories, "en"), [items, categories]);
  const ask = useServerFn(askAssistant);
  const rate = useServerFn(rateAnswer);
  const [initialStorage] = useState(() => {
    let persistence: HistoryPersistence = "persistent";
    let preferenceFailed = false;
    try {
      persistence = parseHistoryPreference(localStorage.getItem(historyPreferenceKey(userId)));
    } catch {
      preferenceFailed = true;
    }
    const opened = openConversation(userId, persistence);
    return { opened, storageFailed: preferenceFailed || opened.readFailed };
  });
  // Messages always belong to exactly one storage record (conv.key); see assistant-history.ts.
  const [conv, setConv] = useState<ConversationState>(initialStorage.opened);
  const [storageFailed, setStorageFailed] = useState(initialStorage.storageFailed);
  const persistence = conv.persistence;
  const messages = conv.messages;
  /** Changes made for one record never land in another (e.g. after a storage switch). */
  const setMessages = (update: Msg[] | ((all: Msg[]) => Msg[]), key = conv.key) =>
    setConv((c) =>
      updateConversation(c, key, typeof update === "function" ? update(c.messages) : update),
    );
  const [remaining, setRemaining] = useState<number | null>(null);
  const [resetAt, setResetAt] = useState(0);
  const [phase, setPhase] = useState<{ phase: AssistantPhase; via: "stream" | "fallback" } | null>(
    null,
  );
  const abortRef = useRef<AbortController | null>(null);
  /** Bumped on reset and unmount; stale async work checks it before writing anything. */
  const genRef = useRef(0);
  const mounted = useRef(true);
  const atBottom = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      genRef.current += 1;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  // Transient notices belong to the storage record they describe (conv.key) and are cleared when
  // another record is shown, so a Stop/error note never appears on an unrelated conversation.
  const [errorNote, setErrorNote] = useState<{ key: string; text: string } | null>(null);
  const setError = (text: string, key = conv.key) => setErrorNote(text ? { key, text } : null);
  const error = errorNote?.key === conv.key ? errorNote.text : "";
  /** Record key set only by the explicit Stop button so a question without an answer is not ambiguous. */
  const [stoppedKey, setStoppedKey] = useState<string | null>(null);
  const stopped = stoppedKey === conv.key;
  const [blockedUntil, setBlockedUntil] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Archy looks thoughtful while an answer is being prepared.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(ARCHY_MOOD_EVENT, { detail: { thinking: busy } }));
  }, [busy]);

  useEffect(() => {
    // Only conversation changes are written, and only to the record they belong to. Opening or
    // switching records never writes, so neither history overwrites the other.
    if (mounted.current && !persistConversation(userId, conv)) setStorageFailed(true);
    if (atBottom.current) listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [conv, userId]);

  const choosePersistence = (next: HistoryPersistence) => {
    if (next === persistence || busy) return;
    // Show the destination's own history. Nothing is copied or removed in either record.
    const opened = switchConversation(conv, userId, next, busy);
    setConv(opened);
    setErrorNote(null);
    setStoppedKey(null);
    let failed = opened.readFailed;
    try {
      localStorage.setItem(historyPreferenceKey(userId), next);
    } catch {
      failed = true;
    }
    setStorageFailed(failed);
  };

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open, busy]);

  // A running answer keeps its input untouched; the prefill only fills an idle question box.
  useEffect(() => {
    if (!prefill || busy) return;
    setInput(prefill.question);
    requestAnimationFrame(() => inputRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new prefill should apply
  }, [prefill?.n]);

  const changesOn = useFeature("ai_radar_changes").allowed;
  const modeKey = `archy-mode-v1:${userId}`;
  const [modeRaw, setModeRaw] = useState<ArchyMode>(() => {
    try {
      const v = localStorage.getItem(modeKey);
      return v === "search" || v === "change" || v === "build" ? v : "ask";
    } catch {
      return "ask";
    }
  });
  const setMode = (m: ArchyMode) => {
    setModeRaw(m);
    try {
      localStorage.setItem(modeKey, m);
    } catch {
      // a light per-browser convenience; the switch still works for this visit
    }
  };
  // Build hands off to the Reports screen (admins) or the Dashboard; each needs its own switch.
  const { isAdmin: buildAdmin } = useAuth();
  const reportScreenOn = useFeature("reports_activity").allowed;
  const reportBuildOn = useFeature("ai_report_builder").allowed && buildAdmin && reportScreenOn;
  const dashboardScreenOn = useFeature("dashboard").allowed;
  const dashboardBuildOn = useFeature("ai_dashboard_builder").allowed && dashboardScreenOn;
  const buildOn = reportBuildOn || dashboardBuildOn;
  const mode: ArchyMode =
    (!changesOn && modeRaw === "change") || (!buildOn && modeRaw === "build") ? "ask" : modeRaw;
  const shownModes = MODES.filter(
    (m) => (changesOn || m.key !== "change") && (buildOn || m.key !== "build"),
  );
  const [builds, setBuilds] = useState<Record<string, BuildCard>>({});
  const buildReport = useServerFn(aiBuildReport);
  const buildDashboard = useServerFn(aiBuildDashboard);

  /** "Build": one AI call returns a validated report/dashboard spec; its screen shows it. */
  const sendBuild = async (text: string) => {
    const gen = genRef.current;
    const recordKey = conv.key;
    const next: Msg[] = [...messages, { id: crypto.randomUUID(), role: "user", content: text }];
    setInput("");
    setError("", recordKey);
    setMessages(next, recordKey);
    setBusy(true);
    setPhase({ phase: "generating", via: "stream" });
    atBottom.current = true;
    const guess = guessViewKind(text);
    const kind: ViewKind =
      guess === "dashboard"
        ? dashboardBuildOn
          ? "dashboard"
          : "report"
        : reportBuildOn
          ? "report"
          : "dashboard";
    const prompt = text.slice(0, 600);
    try {
      const fn = kind === "report" ? buildReport : buildDashboard;
      const r = await fn({ data: { prompt, requestId: `view-${crypto.randomUUID()}` } });
      if (!mounted.current || genRef.current !== gen) return;
      if (!r.ok) {
        setError(tl(r.error), recordKey);
        return;
      }
      const stored = putViewHandoff(userId, { kind, prompt, spec: r.value.spec });
      const id = crypto.randomUUID();
      const card = { kind, title: r.value.spec.title, parts: r.value.result.blocks.length, stored };
      setBuilds((b) => ({ ...b, [id]: card }));
      const where = kind === "report" ? "Reports" : "Dashboard";
      const then = kind === "report" ? "export it" : "pin it if it looks right";
      const parts = `${card.parts} ${card.parts === 1 ? "part" : "parts"}`;
      setMessages(
        [
          ...next,
          {
            id,
            role: "assistant",
            content:
              `I built **${card.title}** (${parts}). Open it on the ${where} screen to check it and ${then}.` +
              (r.value.incomplete ? ` ${INCOMPLETE_VIEW_TEXT}` : ""),
          },
        ],
        recordKey,
      );
    } catch {
      if (mounted.current && genRef.current === gen)
        setError(tx("Could not reach the assistant. Please try again."), recordKey);
    } finally {
      if (mounted.current && genRef.current === gen) {
        setBusy(false);
        setPhase(null);
      }
    }
  };
  const [proposals, setProposals] = useState<Record<string, Proposal>>({});
  const [docs, setDocs] = useState<Record<string, DocsResult>>({});
  const propose = useServerFn(proposeRadarChange);
  const searchDocs = useServerFn(searchOfficialDocs);

  /** "Search": answers from the technology's official documentation page. */
  const sendSearch = async (text: string) => {
    const gen = genRef.current;
    const recordKey = conv.key;
    const next: Msg[] = [...messages, { id: crypto.randomUUID(), role: "user", content: text }];
    setInput("");
    setError("", recordKey);
    setMessages(next, recordKey);
    setBusy(true);
    setPhase({ phase: "generating", via: "stream" });
    atBottom.current = true;
    try {
      const r = await searchDocs({
        data: { question: text, requestId: `doc-${crypto.randomUUID()}` },
      });
      if (!mounted.current || genRef.current !== gen) return;
      if (!r.ok) {
        setError(tl(r.error), recordKey);
        return;
      }
      const id = crypto.randomUUID();
      setDocs((d) => ({ ...d, [id]: r.value }));
      setMessages([...next, { id, role: "assistant", content: r.value.answer }], recordKey);
    } catch {
      if (mounted.current && genRef.current === gen)
        setError(tx("Could not reach the assistant. Please try again."), recordKey);
    } finally {
      if (mounted.current && genRef.current === gen) {
        setBusy(false);
        setPhase(null);
      }
    }
  };

  /** "Change the radar": Archy prepares one change; nothing is saved until the person confirms. */
  const sendChange = async (text: string) => {
    const gen = genRef.current;
    const recordKey = conv.key;
    const next: Msg[] = [...messages, { id: crypto.randomUUID(), role: "user", content: text }];
    setInput("");
    setError("", recordKey);
    setMessages(next, recordKey);
    setBusy(true);
    setPhase({ phase: "generating", via: "stream" });
    atBottom.current = true;
    try {
      const r = await propose({ data: { text, requestId: `chg-${crypto.randomUUID()}` } });
      if (!mounted.current || genRef.current !== gen) return;
      if (!r.ok) {
        setError(tl(r.error), recordKey);
        return;
      }
      const id = crypto.randomUUID();
      setProposals((p) => ({ ...p, [id]: r.value }));
      setMessages([...next, { id, role: "assistant", content: r.value.reply }], recordKey);
    } catch {
      if (mounted.current && genRef.current === gen)
        setError(tx("Could not reach the assistant. Please try again."), recordKey);
    } finally {
      if (mounted.current && genRef.current === gen) {
        setBusy(false);
        setPhase(null);
      }
    }
  };

  const send = async (suggestion?: string) => {
    const text = (suggestion ?? input).trim();
    if (!text || busy || Date.now() < blockedUntil || remaining === 0) return;
    if (!suggestion && mode === "search") return sendSearch(text);
    if (buildOn && !suggestion && mode === "build") return sendBuild(text);
    if (changesOn && !suggestion && (mode === "change" || looksLikeChange(text)))
      return sendChange(text);
    const gen = genRef.current;
    const recordKey = conv.key;
    const controller = new AbortController();
    abortRef.current = controller;
    /** True only while this request is still current for this mounted account conversation. */
    const live = () => mounted.current && genRef.current === gen && abortRef.current === controller;
    setInput("");
    setError("", recordKey);
    setStoppedKey(null);
    const next: Msg[] = [...messages, { id: crypto.randomUUID(), role: "user", content: text }];
    setMessages(next, recordKey);
    setBusy(true);
    setPhase({ phase: "checking", via: "stream" });
    atBottom.current = true;
    const answerId = crypto.randomUUID();
    try {
      const forwarded = prepareAssistantMessages(next);
      const requestId = crypto.randomUUID();
      if (
        !assistantRequestSchema.safeParse({ lang: "en", requestId, messages: forwarded }).success
      ) {
        setError(
          tx(
            "This conversation could not be sent. Keep questions under 2,000 characters or start a new conversation.",
          ),
          recordKey,
        );
        return;
      }
      const payload = { lang: "en", requestId, messages: forwarded };
      const res = await streamWithFallback(
        async (onPhase) => {
          const { data: session } = await supabase.auth.getSession();
          // Never send this account's prompt with another account's token (switch mid-request).
          if (!live() || session.session?.user?.id !== userId) {
            controller.abort();
            throw new DOMException("Account changed", "AbortError");
          }
          const token = session.session?.access_token;
          if (!token) throw new Error("Sign in required");
          const response = await fetch("/api/assistant", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });
          return consumeAssistantStream(response, controller.signal, onPhase);
        },
        (signal) => ask({ data: payload, signal }),
        controller.signal,
        (p, via) => {
          if (live()) setPhase({ phase: p, via });
        },
      );
      if (controller.signal.aborted || !live()) return;
      if (res.ok) {
        setRemaining(res.remainingToday);
        setResetAt(nextDailyReset());
        setMessages(
          [
            ...next,
            {
              id: answerId,
              role: "assistant",
              content: res.reply,
              logId: res.logId,
              refs: res.refs,
              evidence: res.evidence,
            },
          ],
          recordKey,
        );
      } else {
        setError(tl(res.error), recordKey);
        if (res.code === "user_daily_quota") {
          setRemaining(0);
          setResetAt(res.retryAfter ? Date.now() + res.retryAfter * 1000 : nextDailyReset());
        }
        if (res.code === "temporarily_blocked")
          setBlockedUntil(Date.now() + (res.retryAfter ?? 900) * 1000);
      }
    } catch (e) {
      if (controller.signal.aborted || !live()) return;
      const validation =
        e instanceof Error &&
        (e.name === "ZodError" || /too_big|validation|maximum/i.test(e.message));
      setError(
        validation
          ? tx(
              "This conversation could not be sent. Keep questions under 2,000 characters or start a new conversation.",
            )
          : tx("Could not reach the assistant. Please try again."),
        recordKey,
      );
    } finally {
      // A stale request must never clear a newer request's busy state.
      if (abortRef.current === controller) abortRef.current = null;
      if (mounted.current && genRef.current === gen && abortRef.current === null) {
        setBusy(false);
        setPhase(null);
      }
    }
  };

  useEffect(() => {
    if (!blockedUntil) return;
    const timer = setTimeout(() => setBlockedUntil(0), Math.max(0, blockedUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [blockedUntil]);

  useEffect(() => {
    if (remaining !== 0 || !resetAt) return;
    const timer = setTimeout(() => setRemaining(null), Math.max(0, resetAt - Date.now()));
    return () => clearTimeout(timer);
  }, [remaining, resetAt]);

  const reset = () => {
    genRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setPhase(null);
    // Clears only the record currently shown; the other storage option keeps its history.
    const cleared = clearConversation(userId, conv);
    setConv(cleared.state);
    if (!cleared.ok) setStorageFailed(true);
    setErrorNote(null);
    setStoppedKey(null);
    inputRef.current?.focus();
  };

  const [showSettings, setShowSettings] = useState(false);
  const canAsk = !busy && blockedUntil === 0 && remaining !== 0;

  if (!open) return null;
  return (
    <section
      data-assistant-panel=""
      aria-label={tx("Radar assistant")}
      className="assistant-panel fixed bottom-28 end-5 z-50 flex h-[34rem] max-h-[calc(100dvh-12rem)] w-[24rem] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl max-sm:bottom-24"
    >
      {/* Header: who you are talking to, today's allowance, and two quiet actions. */}
      <header className="assistant-head flex shrink-0 items-center gap-3 border-b border-border px-4 py-3">
        <ArchyAvatar className="size-10" />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-semibold leading-tight text-foreground">
            Archy
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary-ink">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-primary" />
              {busy ? tx("Answering") : tx("Radar assistant")}
            </span>
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {remaining === null
              ? tx("Ask about technologies, quadrants and rings")
              : remaining < 0
                ? tx("No personal question limit")
                : tx("{n} questions left today", { n: remaining })}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          disabled={busy}
          onClick={reset}
          aria-label={tx("New conversation")}
          title={tx("New conversation")}
          className="size-9 text-muted-foreground hover:text-foreground"
        >
          <SquarePen className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label={tx("Assistant settings")}
          title={tx("Assistant settings")}
          aria-expanded={showSettings}
          aria-pressed={showSettings}
          onClick={() => setShowSettings((v) => !v)}
          className="size-9 text-muted-foreground hover:text-foreground"
        >
          <Settings2 className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label={tx("Close assistant panel")}
          title={tx("Close")}
          className="size-9 text-muted-foreground hover:text-foreground"
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </header>

      {showSettings && (
        <div className="shrink-0 space-y-3 border-b border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          <div className="space-y-1.5">
            <label
              htmlFor={`assistant-storage-${userId}`}
              className="block text-sm font-medium text-foreground"
            >
              {tx("Conversation storage")}
            </label>
            <select
              id={`assistant-storage-${userId}`}
              value={persistence}
              disabled={busy}
              aria-describedby={`assistant-storage-help-${userId}`}
              onChange={(event) => choosePersistence(parseHistoryPreference(event.target.value))}
              className="h-10 w-full rounded-lg border border-input bg-background px-2 text-sm text-foreground"
            >
              <option value="persistent">{tx("Keep in this browser (default)")}</option>
              <option value="session">{tx("This session only")}</option>
            </select>
            <p id={`assistant-storage-help-${userId}`}>
              {busy
                ? tx("Finish or stop the current answer before changing storage.")
                : tx(
                    "Applies to future storage for your account on this browser. Changing it never deletes existing saved history.",
                  )}{" "}
              {tx(
                "Each option keeps its own conversation; switching shows that option's messages and copies nothing between them.",
              )}
            </p>
          </div>
          <AiUsagePolicy />
        </div>
      )}

      {busy && (
        <p
          role="status"
          className="shrink-0 border-b border-border bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground"
        >
          {tx("Close keeps this request running. Stop cancels it.")}
        </p>
      )}

      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="assistant-list min-h-12 flex-1 space-y-4 overflow-y-auto px-4 py-4"
      >
        {messages.length === 0 && (
          <div className="flex flex-col gap-4 pt-2">
            <div className="flex items-start gap-2.5">
              <ArchyAvatar className="size-8" />
              <div className="rounded-2xl rounded-ss-md bg-muted px-3.5 py-2.5 text-sm leading-relaxed text-foreground">
                {tx(
                  "Hi, I'm Archy. Ask me which technologies to use, what changed on the radar, or why something is on Hold.",
                )}
              </div>
            </div>
            {starters.length > 0 && (
              <div className="ps-10">
                <p className="mb-2 text-xs font-medium text-muted-foreground">{tx("Try asking")}</p>
                <ul className="flex flex-col gap-2">
                  {starters.map((question) => (
                    <li key={question}>
                      <button
                        type="button"
                        disabled={!canAsk}
                        onClick={() => void send(question)}
                        className="flex w-full items-start gap-2 rounded-xl border border-border bg-background px-3 py-2 text-start text-sm text-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 disabled:opacity-50"
                      >
                        <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
                        {question}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} aria-atomic className="flex justify-end">
              <div className="max-w-[82%] whitespace-pre-wrap break-words rounded-2xl rounded-se-md bg-primary px-3.5 py-2.5 text-sm leading-relaxed text-primary-foreground shadow-sm">
                {m.content}
              </div>
            </div>
          ) : (
            <div key={m.id} aria-live="polite" aria-atomic className="flex items-start gap-2.5">
              <ArchyAvatar className="size-8" />
              <div className="min-w-0 max-w-[85%] space-y-2">
                <div className="whitespace-pre-wrap break-words rounded-2xl rounded-ss-md bg-muted px-3.5 py-2.5 text-sm leading-relaxed text-foreground">
                  <BoldText text={m.content} />
                </div>
                {proposals[m.id] && <ProposalCard p={proposals[m.id]!} />}
                {docs[m.id] && <DocsSourceCard d={docs[m.id]!} />}
                {builds[m.id] && <BuildHandoffCard c={builds[m.id]!} />}
                {m.refs && m.refs.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground">{tx("Radar sources:")}</span>
                    {m.refs.map((r) => (
                      <a
                        key={r.id}
                        href={r.href}
                        className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 font-medium text-foreground hover:border-primary/50 hover:text-primary"
                      >
                        <CircleDot className="size-3 text-primary" aria-hidden />
                        {r.name}
                      </a>
                    ))}
                  </div>
                )}
                {m.evidence === false && (
                  <p className="text-xs text-muted-foreground">
                    {tx("No matching radar item — no radar evidence for this answer.")}
                  </p>
                )}
                {m.evidence && !m.refs?.length && (
                  <p className="text-xs text-muted-foreground">
                    {tx("The answer cited no specific item; verify on the radar.")}
                  </p>
                )}
                {m.logId && (
                  <div className="flex items-center gap-0.5">
                    {([1, -1] as const).map((r) => (
                      <Button
                        variant="ghost"
                        size="icon"
                        key={r}
                        aria-label={r === 1 ? tx("Helpful") : tx("Not helpful")}
                        title={r === 1 ? tx("Helpful") : tx("Not helpful")}
                        aria-pressed={m.rating === r}
                        disabled={!!m.rating}
                        onClick={() => {
                          if (!m.logId) return;
                          const gen = genRef.current;
                          setMessages((all) =>
                            all.map((x) => (x.id === m.id ? { ...x, rating: r } : x)),
                          );
                          const logId = m.logId;
                          void submitAnswerRating(
                            () => rate({ data: { logId, rating: r } }),
                            () => {
                              if (!mounted.current || genRef.current !== gen) return;
                              setMessages((all) =>
                                all.map((x) => (x.id === m.id ? { ...x, rating: m.rating } : x)),
                              );
                              setError(tx("Could not save feedback. Please try again."));
                            },
                          );
                        }}
                        className={`size-7 ${m.rating === r ? "text-primary" : "text-muted-foreground hover:text-foreground"} disabled:cursor-default`}
                      >
                        {r === 1 ? (
                          <ThumbsUp className="size-3.5" />
                        ) : (
                          <ThumbsDown className="size-3.5" />
                        )}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ),
        )}
        {busy && (
          <div className="flex items-start gap-2.5" role="status" aria-live="polite">
            <ArchyAvatar className="size-8" />
            <div className="rounded-2xl rounded-ss-md bg-muted px-3.5 py-2.5 text-sm text-muted-foreground">
              <span className="flex items-center gap-2">
                <span className="assistant-dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                {phase?.phase === "generating"
                  ? tx("Writing the answer…")
                  : phase?.phase === "finalizing"
                    ? tx("Recording usage…")
                    : tx("Typing…")}
              </span>
              {phase?.via === "fallback" && (
                <span className="mt-0.5 block text-xs">{tx("Slower connection")}</span>
              )}
            </div>
          </div>
        )}
        {stopped && !busy && (
          <p role="status" className="text-center text-xs text-muted-foreground">
            {tx("Stopped. No answer was added for this question.")}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-center text-xs text-destructive"
          >
            {error}
          </p>
        )}
      </div>

      {remaining === 0 && (
        <p className="shrink-0 border-t border-border px-4 py-2 text-xs text-muted-foreground">
          {tx("Daily allowance used. Resets at {time}.", {
            time: fmtDate(resetAt, {
              dateStyle: "medium",
              timeStyle: "short",
              timeZone: "UTC",
            }),
          })}
        </p>
      )}
      {storageFailed && (
        <p
          role="status"
          className="shrink-0 border-t border-border px-4 py-1.5 text-xs text-muted-foreground"
        >
          {tx(
            "Browser storage is unavailable. New messages will remain only while this page stays open.",
          )}
        </p>
      )}

      {/* Composer: one rounded field with the send/stop control inside it. */}
      <div className="shrink-0 border-t border-border bg-card px-3 pb-2 pt-2">
        <div
          role="radiogroup"
          aria-label={tx("What do you want to do?")}
          className="mb-2 grid gap-1 rounded-xl bg-muted p-1 text-xs"
          style={{
            gridTemplateColumns: `repeat(${shownModes.length === 4 ? 2 : shownModes.length}, minmax(0, 1fr))`,
          }}
        >
          {shownModes.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              role="radio"
              aria-checked={mode === key}
              disabled={busy}
              onClick={() => setMode(key)}
              className={`flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 font-semibold transition-colors ${mode === key ? "bg-background text-foreground shadow-sm ring-1 ring-primary/40" : "text-muted-foreground hover:text-foreground"}`}
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              {tx(label)}
            </button>
          ))}
        </div>
        <div className="flex items-end gap-2 rounded-xl border border-input bg-background p-1.5 ps-3 shadow-sm focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
          <textarea
            ref={inputRef}
            aria-label={tx("Assistant question")}
            value={input}
            disabled={busy || blockedUntil > 0 || remaining === 0}
            maxLength={2000}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            rows={1}
            placeholder={
              mode === "build"
                ? tx("e.g. A dashboard of technologies per ring, with overdue reviews")
                : mode === "change"
                  ? tx("e.g. Set Kafka's license to Opensource")
                  : mode === "search"
                    ? tx("e.g. What is the latest Kubernetes release?")
                    : tx("Ask Archy about the radar…")
            }
            className="max-h-28 min-h-9 flex-1 resize-none bg-transparent py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          {busy ? (
            <Button
              variant="outline"
              size="sm"
              aria-label={tx("Stop answer and cancel request")}
              onClick={() => {
                setStoppedKey(conv.key);
                abortRef.current?.abort();
              }}
              className="h-9"
            >
              <Square className="size-3.5" />
              {tx("Stop")}
            </Button>
          ) : (
            <Button
              size="icon"
              onClick={() => void send()}
              disabled={busy || blockedUntil > 0 || remaining === 0 || !input.trim()}
              aria-label={tx("Send")}
              title={tx("Send")}
              className="size-9 shrink-0"
            >
              <ArrowUp className="size-4" />
            </Button>
          )}
        </div>
        <p className="mt-1.5 px-1 text-xs text-muted-foreground">
          {mode === "build"
            ? tx(
                "Archy describes the report or dashboard; it is built from the radar data you can see and opened on its screen. Nothing is saved until you pin it.",
              )
            : mode === "change"
              ? tx(
                  "Archy prepares the change; nothing is saved until you confirm. Your permissions decide whether it is saved or sent as a request.",
                )
              : mode === "search"
                ? tx(
                    "Archy reads the technology's official documentation page (its saved Documentation link) and answers from it, with the source.",
                  )
                : tx(
                    "Enter to send, Shift + Enter for a new line. Answers come from the radar; check before you decide.",
                  )}
        </p>
      </div>
    </section>
  );
}

/** Small round portrait of Archy used in the header and next to answers. */
type ArchyMode = "ask" | "search" | "change" | "build";
const MODES: { key: ArchyMode; label: string; Icon: typeof MessageCircle }[] = [
  { key: "ask", label: "Ask about the radar", Icon: MessageCircle },
  { key: "search", label: "Search official docs", Icon: BookOpenText },
  { key: "change", label: "Change a technology", Icon: PencilLine },
  { key: "build", label: "Build a report or dashboard", Icon: LayoutDashboard },
];

/** Link from an Archy "Build" answer to the screen that shows (and exports or pins) it. */
function BuildHandoffCard({ c }: { c: BuildCard }) {
  const className =
    "inline-flex min-h-9 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium hover:border-primary/60";
  if (!c.stored)
    return (
      <p className="text-xs text-muted-foreground">
        {"This browser blocked temporary storage, so open the screen and ask there instead."}
      </p>
    );
  return c.kind === "report" ? (
    <Link
      to="/manage"
      search={{ section: "activity", tab: "reports" } as never}
      className={className}
    >
      <LayoutDashboard className="size-4" aria-hidden />
      {"Open in Reports"}
    </Link>
  ) : (
    <Link to="/dashboard" className={className}>
      <LayoutDashboard className="size-4" aria-hidden />
      {"Open in Dashboard"}
    </Link>
  );
}

/** Where a "Search" answer came from: the official page, and the passages it relied on. */
function DocsSourceCard({ d }: { d: DocsResult }) {
  const { tx } = useI18n();
  if (!d.source) return null;
  let host = d.source;
  try {
    host = new URL(d.source).hostname;
  } catch {
    // keep the raw text
  }
  return (
    <div className="rounded-xl border border-border bg-card p-3 text-xs shadow-sm">
      {d.excerpts.length > 0 && (
        <ul className="mb-2 space-y-1.5">
          {d.excerpts.map((e, i) => (
            <li
              key={i}
              className="border-s-2 border-primary/40 ps-2 italic text-muted-foreground [overflow-wrap:anywhere]"
            >
              “{e}”
            </li>
          ))}
        </ul>
      )}
      <p className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted-foreground">{tx("Source:")}</span>
        <a
          href={d.source}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex min-w-0 items-center gap-1 font-medium text-primary hover:underline"
        >
          <span className="truncate">{d.sourceTitle || host}</span>
          <ExternalLink className="size-3 shrink-0" aria-hidden />
        </a>
        {!d.found && (
          <span className="text-muted-foreground">· {tx("the page does not answer this")}</span>
        )}
      </p>
    </div>
  );
}

function ArchyAvatar({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`assistant-avatar relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`}
    >
      <img src={archyPortrait} alt="" draggable={false} className="size-full object-contain" />
    </span>
  );
}
