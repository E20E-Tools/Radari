import { supabase } from "@/integrations/supabase/client";
import { useEffect, useMemo, useRef, useState } from "react";
import { BoldText } from "@/lib/bold-text";
import {
  MessageCircleQuestion,
  Send,
  RotateCcw,
  ThumbsUp,
  ThumbsDown,
  Square,
  X,
} from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { streamWithFallback, consumeAssistantStream } from "@/lib/assistant-wire";
import { assistantStarters, nextDailyReset } from "@/lib/assistant-starters";
import { ASK_ASSISTANT_EVENT, type AskAssistantDetail } from "@/lib/assistant-prompt";
import { useRadarStore } from "@/lib/radar-store";
import { useLocation } from "@tanstack/react-router";
import { askAssistant, rateAnswer } from "@/lib/assistant.functions";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { AiUsagePolicy } from "@/components/AiUsagePolicy";
import { ArchyGuide } from "@/components/archy/ArchyGuide";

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
    return () => window.removeEventListener(ASK_ASSISTANT_EVENT, onAsk);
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
  const starters = useMemo(
    () => assistantStarters(items, categories, "en"),
    [items, categories, "en"],
  );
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

  const send = async (suggestion?: string) => {
    const text = (suggestion ?? input).trim();
    if (!text || busy || Date.now() < blockedUntil || remaining === 0) return;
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

  return (
    <>
      {open && (
        <div
          data-assistant-panel=""
          className="fixed bottom-44 end-5 z-50 flex h-[28rem] max-h-[calc(100dvh-12rem)] max-sm:bottom-36 w-[22rem] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl"
        >
          {/* Compact two-row header so phone/short screens keep room for messages and the input. */}
          <div className="shrink-0 border-b border-border px-4 py-2.5">
            <div className="flex items-center gap-2">
              <MessageCircleQuestion className="size-5 shrink-0 text-primary" />
              <p className="min-w-0 flex-1 text-sm font-semibold text-foreground">
                {tx("Radar assistant")}
              </p>
              <Button
                variant="ghost"
                disabled={busy}
                onClick={reset}
                aria-label={tx("New conversation")}
                title={tx("New conversation")}
                className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <RotateCcw className="size-4" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={onClose}
                aria-label={tx("Close assistant panel")}
                className="shrink-0 px-2 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" aria-hidden="true" />
                {tx("Close")}
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-x-2">
              <p className="min-w-40 flex-1 text-xs text-muted-foreground">
                {tx("Ask about technologies, quadrants and rings")}
              </p>
              <AiUsagePolicy />
            </div>
            {remaining !== null && (
              <p className="text-xs text-muted-foreground" role="status">
                {remaining < 0
                  ? tx("No personal question limit")
                  : tx("{n} questions left today", { n: remaining })}
              </p>
            )}
          </div>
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
            className="min-h-12 flex-1 space-y-3 overflow-y-auto p-3"
          >
            {messages.length === 0 && (
              <div className="flex flex-col items-start gap-2">
                {starters.map((question) => (
                  <Button
                    key={question}
                    variant="outline"
                    size="sm"
                    className="h-auto max-w-full whitespace-normal text-start"
                    disabled={busy || remaining === 0}
                    onClick={() => void send(question)}
                  >
                    {question}
                  </Button>
                ))}
              </div>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                aria-live={m.role === "assistant" ? "polite" : "off"}
                aria-atomic
                className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-2 text-sm ${
                    m.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground"
                  }`}
                >
                  {m.role === "assistant" ? <BoldText text={m.content} /> : m.content}
                  {m.role === "assistant" && m.refs && m.refs.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1 text-xs">
                      <span className="text-muted-foreground">{tx("Radar sources:")}</span>
                      {m.refs.map((r) => (
                        <a
                          key={r.id}
                          href={r.href}
                          className="rounded border border-border px-1.5 underline"
                        >
                          {r.name}
                        </a>
                      ))}
                    </div>
                  )}
                  {m.role === "assistant" && m.evidence === false && (
                    <div className="mt-1.5 text-xs text-muted-foreground">
                      {tx("No matching radar item — no radar evidence for this answer.")}
                    </div>
                  )}
                  {m.role === "assistant" && m.evidence && !m.refs?.length && (
                    <div className="mt-1.5 text-xs text-muted-foreground">
                      {tx("The answer cited no specific item; verify on the radar.")}
                    </div>
                  )}
                  {m.role === "assistant" && m.logId && (
                    <div className="mt-1.5 flex gap-1">
                      {([1, -1] as const).map((r) => (
                        <Button
                          variant="ghost"
                          key={r}
                          aria-label={r === 1 ? tx("Helpful") : tx("Not helpful")}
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
                          className={`rounded p-1 ${m.rating === r ? "text-primary" : "text-muted-foreground hover:text-foreground"} disabled:cursor-default`}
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
            ))}
            {busy && (
              <div className="flex justify-start" role="status" aria-live="polite">
                <div className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
                  {phase?.phase === "generating"
                    ? tx("Writing the answer…")
                    : phase?.phase === "finalizing"
                      ? tx("Recording usage…")
                      : tx("Typing…")}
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
            {error && <p className="text-center text-xs text-destructive">{error}</p>}
          </div>

          {remaining === 0 && (
            <p className="shrink-0 px-3 py-2 text-xs text-muted-foreground">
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
              className="shrink-0 border-t border-border px-3 py-1.5 text-xs text-muted-foreground"
            >
              {tx(
                "Browser storage is unavailable. New messages will remain only while this page stays open.",
              )}
            </p>
          )}
          {/* The only shrinkable block: when open on a short screen it scrolls instead of pushing
              the question box and Send/Stop out of the panel. */}
          <details className="min-h-0 shrink overflow-y-auto border-t border-border text-xs text-muted-foreground">
            <summary className="min-h-9 cursor-pointer px-3 py-2.5 font-medium text-foreground">
              {tx("Conversation storage")}
            </summary>
            <div className="space-y-2 px-3 pb-3">
              <label htmlFor={`assistant-storage-${userId}`} className="block font-medium">
                {tx("Future storage for this account")}
              </label>
              <select
                id={`assistant-storage-${userId}`}
                value={persistence}
                disabled={busy}
                aria-describedby={`assistant-storage-help-${userId}`}
                onChange={(event) => choosePersistence(parseHistoryPreference(event.target.value))}
                className="h-10 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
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
          </details>
          <div className="flex shrink-0 items-end gap-2 border-t border-border p-2">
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
              placeholder={tx("Type your question…")}
              className="max-h-24 flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            />
            {busy ? (
              <Button
                variant="outline"
                aria-label={tx("Stop answer and cancel request")}
                onClick={() => {
                  setStoppedKey(conv.key);
                  abortRef.current?.abort();
                }}
              >
                <Square className="size-4" />
                {tx("Stop")}
              </Button>
            ) : (
              <Button
                onClick={() => void send()}
                disabled={busy || blockedUntil > 0 || remaining === 0 || !input.trim()}
                aria-label={tx("Send")}
                className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground disabled:opacity-50"
              >
                <Send className="size-4" />
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
