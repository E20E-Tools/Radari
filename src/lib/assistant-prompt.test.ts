import { describe, expect, test } from "bun:test";
import { checkAiScope } from "./ai-protection";
import { ASK_ASSISTANT_EVENT, askAssistantAbout, technologyQuestion } from "./assistant-prompt";

describe("ask the assistant about a technology", () => {
  test("the prefilled question names the technology and passes the scope guard", () => {
    const q = technologyQuestion("Kubernetes");
    expect(q).toContain("Kubernetes");
    expect(checkAiScope(q, ["Kubernetes"])).toBeNull();
  });

  test("dispatches one window event carrying only the question", () => {
    const seen: unknown[] = [];
    const target = new EventTarget();
    target.addEventListener(ASK_ASSISTANT_EVENT, (e) => seen.push((e as CustomEvent).detail));
    askAssistantAbout("Go", target);
    expect(seen).toEqual([{ question: technologyQuestion("Go") }]);
  });
});
