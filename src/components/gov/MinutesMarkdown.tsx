import ReactMarkdown from "react-markdown";
import { keepLineBreaks, safeMinutesHref } from "@/lib/minutes-format";

/**
 * Formatted minutes (loaded lazily, so the markdown stack stays out of GovCom start-up). Only a
 * small set of elements renders; anything else keeps its text. Links must be https or mailto.
 */
export default function MinutesMarkdown({ text }: { text: string }) {
  return (
    <div className="space-y-2 text-sm [&_blockquote]:border-s-2 [&_blockquote]:border-border [&_blockquote]:ps-3 [&_blockquote]:text-muted-foreground [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:ps-5 [&_ul]:list-disc [&_ul]:ps-5">
      <ReactMarkdown
        allowedElements={[
          "h2",
          "h3",
          "p",
          "strong",
          "em",
          "ul",
          "ol",
          "li",
          "a",
          "br",
          "blockquote",
        ]}
        unwrapDisallowed
        components={{
          a: ({ href, children }) =>
            safeMinutesHref(href) ? (
              <a href={href} rel="noopener noreferrer" target="_blank" className="underline">
                {children}
              </a>
            ) : (
              <span>{children}</span>
            ),
        }}
      >
        {keepLineBreaks(text)}
      </ReactMarkdown>
    </div>
  );
}
