/** Per-page head metadata for the committee section (private pages, never indexed). */
export const committeeHead = (title: string, description: string) => ({
  meta: [
    { title: `${title} — Governance committee` },
    { name: "description", content: description },
    { name: "robots", content: "noindex" },
    { property: "og:title", content: `${title} — Governance committee` },
    { property: "og:description", content: description },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ],
});
