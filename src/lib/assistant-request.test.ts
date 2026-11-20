import { expect, test } from "bun:test";
import {
  assistantRequestSchema,
  prepareAssistantMessages,
  submitAnswerRating,
} from "./assistant-request";
import { buildForwardTurns } from "./ai-protection";
import { AI_LIMITS } from "./limits";

const request = (messages: ReturnType<typeof prepareAssistantMessages>) => ({
  lang: "en",
  requestId: "test-request",
  messages,
});
test("long assistant reply does not prevent the next question; user limit remains 2000", () => {
  const messages = prepareAssistantMessages([
    { role: "user", content: "Docker on the radar" },
    { role: "assistant", content: "x".repeat(20000) },
    { role: "user", content: "Tell me more about Docker" },
  ]);
  expect(messages[1]?.content.length).toBe(6000);
  expect(assistantRequestSchema.safeParse(request(messages)).success).toBe(true);
  expect(
    assistantRequestSchema.safeParse(request([{ role: "user", content: "x".repeat(2001) }]))
      .success,
  ).toBe(false);
  expect(
    assistantRequestSchema.safeParse(request([{ role: "assistant", content: "x".repeat(8000) }]))
      .success,
  ).toBe(true);
  expect(
    assistantRequestSchema.safeParse(request([{ role: "assistant", content: "x".repeat(8001) }]))
      .success,
  ).toBe(false);
  expect(
    buildForwardTurns(messages, ["Docker"], AI_LIMITS.maxTurns).reduce(
      (n, m) => n + m.content.length,
      0,
    ),
  ).toBeLessThanOrEqual(6000);
});
test("over twenty exchanges send only the last maxTurns*2 messages", () => {
  const history = Array.from({ length: 61 }, (_, i) => ({
    role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
    content: `Docker ${i}`,
  }));
  const messages = prepareAssistantMessages(history);
  expect(messages.length).toBe(24);
  expect(messages[0]?.content).toBe("Docker 37");
  expect(messages.at(-1)?.content).toBe("Docker 60");
  expect(assistantRequestSchema.safeParse(request(messages)).success).toBe(true);
});
test("failed ratings roll back; successful ratings remain", async () => {
  let rollbacks = 0;
  const rollback = () => {
    rollbacks++;
  };
  await submitAnswerRating(async () => ({ ok: false }), rollback);
  expect(rollbacks).toBe(1);
  await submitAnswerRating(async () => {
    throw new Error("offline");
  }, rollback);
  expect(rollbacks).toBe(2);
  await submitAnswerRating(async () => ({ ok: true }), rollback);
  expect(rollbacks).toBe(2);
});
