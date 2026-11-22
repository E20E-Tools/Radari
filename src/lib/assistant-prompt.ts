/**
 * "Ask Archy about this technology": the detail panel fires one window event and the assistant
 * opens with the question prefilled. Nothing is sent until the user presses Send.
 */
export const ASK_ASSISTANT_EVENT = "tech-radar:ask-assistant";

export interface AskAssistantDetail {
  question: string;
}

export function technologyQuestion(name: string): string {
  return `Tell me about ${name} on the radar: owner, ring, last approval or change, last update and next review.`;
}

/** The assistant loads after the page; a question asked before it is listening waits here. */
let pendingAsk: string | null = null;
let listening = false;
export function markAssistantListening(on: boolean): void {
  listening = on;
}
export function takePendingAsk(): string | null {
  const q = pendingAsk;
  pendingAsk = null;
  return q;
}

export function askAssistantAbout(name: string, target: EventTarget = window): void {
  askAssistant(technologyQuestion(name), target);
}

/** Opens the assistant with any question prefilled (the person still presses Send). */
export function askAssistant(question: string, target: EventTarget = window): void {
  const detail: AskAssistantDetail = { question };
  if (!listening) pendingAsk = question;
  target.dispatchEvent(new CustomEvent(ASK_ASSISTANT_EVENT, { detail }));
}

/** Suggested questions for the page the person is on. */
export function technologyQuestions(name: string): string[] {
  return [
    technologyQuestion(name),
    `What are the risks of using ${name}, and what should we check before adopting it?`,
    `Which alternatives to ${name} are on the radar, and how do they compare?`,
    `Which technologies and teams depend on ${name}?`,
  ];
}

export function requestQuestions(name: string, kind: string): string[] {
  const what =
    kind === "add" ? `adding ${name}` : kind === "remove" ? `removing ${name}` : `${name}`;
  return [
    `Summarise the request about ${what} and what a reviewer should check.`,
    `What could go wrong if we approve the request about ${what}?`,
    `Is ${name} similar to anything already on the radar?`,
  ];
}
