import ReactMarkdown from "react-markdown";
import { safeHomeHttps } from "@/lib/home-layout";
import { MENU_PAGES } from "@/lib/nav-menu";

/**
 * Home text block markdown (paragraphs, bold, italic, safe links). Its own module so the markdown
 * stack loads only where a home text block is shown, not with every page's start-up code.
 */
export default function HomeRichText({ text }: { text: string }) {
  return (
    <ReactMarkdown
      allowedElements={["p", "strong", "em", "a", "br"]}
      unwrapDisallowed
      components={{
        a: ({ href, children }) =>
          href && (safeHomeHttps(href) || MENU_PAGES.some((page) => page.to === href)) ? (
            <a href={href} rel="noopener noreferrer" className="underline">
              {children}
            </a>
          ) : (
            <span>{children}</span>
          ),
      }}
    >
      {text}
    </ReactMarkdown>
  );
}
