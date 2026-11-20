import { z } from "zod";
import { MAX_KEYED_PAGE_SIZE, MAX_PAGE_SIZE } from "./pagination";
export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Cache-Control": "no-store",
};
export const publicJson = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: corsHeaders });
export const retiredEditionsResponse = () => publicJson({ error: "gone" }, 410);
export const publicOptions = () => new Response(null, { status: 204, headers: corsHeaders });
export function technologyQuery(keyed: boolean) {
  return z.object({
    ring: z.enum(["adopt", "trial", "assess", "hold"]).optional(),
    quadrant: z.string().trim().min(1).max(200).optional(),
    q: z.string().trim().max(200).optional(),
    page: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER).default(1),
    per_page: z.coerce
      .number()
      .int()
      .min(1)
      .max(keyed ? MAX_KEYED_PAGE_SIZE : MAX_PAGE_SIZE)
      .default(25),
    cursor: z.string().max(40).optional(),
  });
}
export function apiHead(title: string, description: string) {
  return {
    meta: [
      { title },
      { name: "description", content: description },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  };
}
