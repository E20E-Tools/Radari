import { safeUrl } from "./item-guidance";

export const COMMENT_MAX = 2000;
export const COMMENT_EDIT_WINDOW_MINUTES = 15;

/** Plain-text comment validation shared by the form and the server functions. */
export function validateCommentBody(
  raw: string,
): { ok: true; body: string } | { ok: false; error: string } {
  const body = raw.trim();
  if (body.length < 1) return { ok: false, error: "Write a comment first" };
  if (body.length > COMMENT_MAX)
    return { ok: false, error: `Comment is limited to ${COMMENT_MAX} characters` };
  return { ok: true, body };
}

export function validateHideReason(
  raw: string,
): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = raw.trim();
  if (reason.length < 3) return { ok: false, error: "Give a short reason (at least 3 characters)" };
  if (reason.length > 200) return { ok: false, error: "Reason is limited to 200 characters" };
  return { ok: true, reason };
}

export interface CommentSegment {
  kind: "text" | "link";
  text: string;
  href?: string;
}

const URL_RE = /https?:\/\/[^\s<>"']+/gi;

/** Splits a plain-text comment into text and safe-link segments. Only http(s)
 *  URLs that pass safeUrl become links; everything else stays literal text. */
export function linkifyComment(body: string): CommentSegment[] {
  const out: CommentSegment[] = [];
  let last = 0;
  for (const m of body.matchAll(URL_RE)) {
    const idx = m.index ?? 0;
    const href = safeUrl(m[0]);
    if (!href) continue;
    if (idx > last) out.push({ kind: "text", text: body.slice(last, idx) });
    out.push({ kind: "link", text: m[0], href });
    last = idx + m[0].length;
  }
  if (last < body.length) out.push({ kind: "text", text: body.slice(last) });
  return out;
}

/** Authors may edit within the window while the comment is visible. */
export function canEditComment(
  c: {
    userId: string;
    createdAt: string;
    hiddenBy: string | null;
  },
  viewerId: string,
  now = Date.now(),
): boolean {
  return (
    c.userId === viewerId &&
    !c.hiddenBy &&
    now - new Date(c.createdAt).getTime() <= COMMENT_EDIT_WINDOW_MINUTES * 60_000
  );
}
