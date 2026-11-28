/**
 * Formatted committee minutes: plain text with a small markdown subset (headings, bold, italic,
 * lists, links, quotes). Stored in the same text field, so plain minutes, AI drafts and exports
 * keep working; only the screen renders the formatting.
 */
export type MinutesFormat =
  "heading" | "bold" | "italic" | "bullets" | "numbers" | "quote" | "link";

export interface Edit {
  text: string;
  start: number;
  end: number;
}

const lineStart = (t: string, i: number) => t.lastIndexOf("\n", i - 1) + 1;
const lineEnd = (t: string, i: number) => {
  const n = t.indexOf("\n", i);
  return n === -1 ? t.length : n;
};

/**
 * Applies one toolbar format to the selection. Inline formats wrap the selected text (or insert a
 * placeholder); line formats prefix every selected line. Returns the new text and selection.
 */
export function applyFormat(text: string, start: number, end: number, kind: MinutesFormat): Edit {
  const sel = text.slice(start, end);
  const wrap = (before: string, after: string, placeholder: string): Edit => {
    const inner = sel || placeholder;
    const out = text.slice(0, start) + before + inner + after + text.slice(end);
    return { text: out, start: start + before.length, end: start + before.length + inner.length };
  };
  if (kind === "bold") return wrap("**", "**", "bold text");
  if (kind === "italic") return wrap("_", "_", "italic text");
  if (kind === "link") {
    const label = sel || "link text";
    const out = `${text.slice(0, start)}[${label}](https://)${text.slice(end)}`;
    const urlAt = start + label.length + 3;
    return { text: out, start: urlAt, end: urlAt + "https://".length };
  }
  const from = lineStart(text, start);
  const to = lineEnd(text, Math.max(start, end - (end > start && text[end - 1] === "\n" ? 1 : 0)));
  const lines = text.slice(from, to).split("\n");
  const prefix = (i: number) =>
    kind === "heading" ? "## " : kind === "bullets" ? "- " : kind === "quote" ? "> " : `${i + 1}. `;
  const done = lines.map((l, i) => prefix(i) + l.replace(/^(#{1,6} |- |> |\d+\. )/, ""));
  const block = done.join("\n");
  return {
    text: text.slice(0, from) + block + text.slice(to),
    start: from,
    end: from + block.length,
  };
}

/**
 * Keeps single line breaks as written (plain minutes and AI drafts use them for lines) by turning
 * them into markdown hard breaks, except around block markers and blank lines.
 */
export function keepLineBreaks(md: string): string {
  return md
    .split("\n")
    .map((line, i, all) => {
      const next = all[i + 1];
      if (next === undefined || line.trim() === "" || next.trim() === "") return line;
      if (/^(#{1,6} |- |> |\d+\. )/.test(next) || /^(#{1,6} )/.test(line)) return line;
      return `${line}  `;
    })
    .join("\n");
}

/** Only https links (and mailto) are kept as links in rendered minutes. */
export const safeMinutesHref = (href: string | undefined) =>
  !!href && (/^https:\/\/[^\s"<>]+$/i.test(href) || /^mailto:[^\s"<>]+$/i.test(href));
