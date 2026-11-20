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

export function askAssistantAbout(name: string, target: EventTarget = window): void {
  const detail: AskAssistantDetail = { question: technologyQuestion(name) };
  target.dispatchEvent(new CustomEvent(ASK_ASSISTANT_EVENT, { detail }));
}
