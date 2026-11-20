import { expect, test } from "bun:test";
import { httpErrorLogCode, providerErrorCode, streamErrorLogCode } from "./ai-provider-error";

test("keeps only a safe JSON error code", () => {
  expect(
    httpErrorLogCode(401, '{"error":{"code":"invalid_api_key","message":"key sk-abc123 bad"}}'),
  ).toBe("http_401:invalid_api_key");
  expect(httpErrorLogCode(429, '{"error":{"type":"rate_limit_exceeded"}}')).toBe(
    "http_429:rate_limit_exceeded",
  );
});
test("drops free text, unsafe codes and non-JSON bodies", () => {
  expect(httpErrorLogCode(500, "Internal error: your prompt was ...")).toBe("http_500");
  expect(httpErrorLogCode(400, '{"error":{"code":"bad key sk-123","message":"x"}}')).toBe(
    "http_400",
  );
  expect(providerErrorCode('{"error":{"code":"' + "a".repeat(41) + '"}}')).toBe("");
});
test("stream errors keep only a safe code", () => {
  expect(streamErrorLogCode({ message: "echo of prompt", code: "context_length_exceeded" })).toBe(
    "context_length_exceeded",
  );
  expect(streamErrorLogCode({ message: "echo of prompt" })).toBe("stream_error");
  expect(streamErrorLogCode("plain text")).toBe("stream_error");
});
