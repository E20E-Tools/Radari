// react-markdown + remark-gfm + rehype-highlight (with highlight.js) are heavy;
// this module is loaded lazily only when an ADR dialog actually shows markdown.
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

export function AdrMarkdown({ markdown }: { markdown: string }) {
  return (
    <article className="adr-md" dir="ltr" lang="en">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
        {markdown}
      </ReactMarkdown>
    </article>
  );
}
