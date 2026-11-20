import { expect, test } from "bun:test";
import { debounce, deliveryDecision, MAX_DELIVERY_ATTEMPTS } from "./team-webhooks";
import { readsFullData } from "./public-read";
import { historyStore } from "./assistant-history";

test("delivery becomes dead after 5 failed attempts", () => {
  expect(MAX_DELIVERY_ATTEMPTS).toBe(5);
  expect(deliveryDecision({ status: "failed", attempts: 5 })).toBe("dead");
  expect(deliveryDecision({ status: "failed", attempts: 4 })).toBe("send");
  expect(deliveryDecision({ status: "sent", attempts: 5 })).toBe("done");
});

test("debounce runs once, 500 ms after the last call", async () => {
  let n = 0;
  const d = debounce(() => n++, 50);
  for (let i = 0; i < 20; i++) d();
  expect(n).toBe(0);
  await new Promise((r) => setTimeout(r, 80));
  expect(n).toBe(1);
});

test("embed always reads public data, even signed in", () => {
  expect(readsFullData("/embed", true)).toBe(false);
  expect(readsFullData("/embed/", true)).toBe(false);
  expect(readsFullData("/", true)).toBe(true);
  expect(readsFullData("/", false)).toBe(false);
});

test("assistant history key includes the user id", () => {
  expect(historyStore("u1").key).toBe("radar-assistant-v1:u1");
  expect(historyStore(null).key).toBe("radar-assistant-v1:guest");
});
