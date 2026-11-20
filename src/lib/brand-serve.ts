import { brandContentType } from "./brand-logo";

type Download = (file: string) => Promise<{ data: Blob | null; error: unknown }>;
type Log = {
  debug: (event: string, fields?: Record<string, unknown>) => void;
  error: (event: string, fields?: Record<string, unknown>) => void;
};

const text = { "Content-Type": "text/plain; charset=utf-8" };

/** 404 for /brand/: a short public cache so repeated misses stay cheap and can't flood storage or logs. */
export const brandNotFound = () =>
  new Response("Not found", {
    status: 404,
    headers: { ...text, "Cache-Control": "public, max-age=60" },
  });

/** Serves one logo file; storage details never reach the response. */
export async function serveBrandFile(file: string, download: Download, log: Log) {
  const type = brandContentType(file);
  if (!type) return brandNotFound();
  try {
    const { data, error } = await download(file);
    if (error || !data) {
      // Misses are expected (old links, probes); debug only so the route can't flood logs.
      log.debug("brand.not_found", { file });
      return brandNotFound();
    }
    return new Response(data.stream(), {
      headers: {
        "Content-Type": type,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'",
      },
    });
  } catch {
    log.error("brand.read_failed", { file });
    return new Response("Unavailable", {
      status: 500,
      headers: { ...text, "Cache-Control": "no-store" },
    });
  }
}
