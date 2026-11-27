// react-markdown + remark-gfm + rehype-highlight (with highlight.js) are heavy;
// this module is loaded lazily only when an ADR dialog actually shows markdown.
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

/**
 * ADR text comes from an allow-listed repository but is still third-party content. Images are shown
 * as links, never loaded, so opening an ADR does not tell an outside host who viewed it and when
 * (review 2026-11-27 L8). Links keep react-markdown's default URL sanitising.
 */
const ADR_COMPONENTS: Components = {
  img: ({ src, alt }) => {
    const label = `Image: ${alt?.trim() || "untitled"}`;
    return typeof src === "string" && /^https:\/\//i.test(src) ? (
      <a href={src} target="_blank" rel="noopener noreferrer">
        {label}
      </a>
    ) : (
      <span>{label}</span>
    );
  },
};

export function AdrMarkdown({ markdown }: { markdown: string }) {
  return (
    <article className="adr-md" dir="ltr" lang="en">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={ADR_COMPONENTS}
      >
        {markdown}
      </ReactMarkdown>
    </article>
  );
}
