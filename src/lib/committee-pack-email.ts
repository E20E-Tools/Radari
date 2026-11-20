/** Pre-read pack email (subject and plain text); times in Asia/Riyadh. */
import { minutesDate } from "./committee-minutes-draft";

export function packEmailText(m: {
  title: string;
  meetsAt: string;
  location: string;
  url: string;
}) {
  const title = m.title
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 150);
  const en = minutesDate(m.meetsAt, "en");
  const loc = m.location.replace(/[\r\n]+/g, " ").trim();
  return {
    subject: `Pre-read pack: ${title}`,
    text: [
      `The pre-read pack for "${title}" is ready.`,
      `Date: ${en} (Riyadh)`,
      ...(loc ? [`Location: ${loc}`] : []),
      `Open the pack (sign-in required): ${m.url}`,
      "",
      "A calendar invite is attached.",
    ].join("\n"),
  };
}
