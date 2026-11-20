import { useRef, useState } from "react";
import type { ToolResult } from "@/lib/ai-tools";

/**
 * Calls one AI tool server function with a fresh request id and keeps its busy/error/result state.
 * A newer call or unmount makes an older answer stale, so it is never shown.
 */
export function useAiTool<A extends object, T>(
  fn: (o: { data: A & { requestId: string } }) => Promise<ToolResult<T>>,
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [value, setValue] = useState<T | null>(null);
  const gen = useRef(0);
  const run = async (args: A): Promise<T | null> => {
    const g = ++gen.current;
    setBusy(true);
    setError("");
    try {
      const r = await fn({ data: { ...args, requestId: `ai-${crypto.randomUUID()}` } });
      if (g !== gen.current) return null;
      if (!r.ok) {
        setError(r.error || "The AI could not answer. Try again.");
        return null;
      }
      setValue(r.value);
      return r.value;
    } catch {
      if (g === gen.current) setError("Could not reach the AI service. Try again.");
      return null;
    } finally {
      if (g === gen.current) setBusy(false);
    }
  };
  const reset = () => {
    gen.current++;
    setBusy(false);
    setError("");
    setValue(null);
  };
  return { busy, error, value, run, reset };
}
