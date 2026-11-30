import type { ReactNode } from "react";

/** Content titles share typography without changing each page's surrounding controls. */
export function PageHeading({
  children,
  level = 1,
  className = "",
  inheritColor = false,
  quiet = false,
}: {
  children: ReactNode;
  level?: 1 | 2;
  className?: string;
  /** On a coloured band: keep the band's text colour instead of the theme foreground. */
  inheritColor?: boolean;
  /**
   * Page title without a visible heading on wide screens (owner request, 30 Nov 2026), where the
   * main menu highlights the current page. Below `lg` that menu is folded away, so the title shows
   * as a small label there. Screen readers always get the heading.
   */
  quiet?: boolean;
}) {
  const Heading = level === 2 ? "h2" : "h1";
  if (quiet)
    return (
      <Heading
        className={`text-sm font-semibold text-muted-foreground [overflow-wrap:anywhere] lg:sr-only ${className}`}
      >
        {children}
      </Heading>
    );
  return (
    <Heading
      className={`min-w-0 max-w-full break-words font-display text-2xl font-semibold leading-normal tracking-normal ${inheritColor ? "" : "text-foreground"} [overflow-wrap:anywhere] ${className}`}
    >
      {children}
    </Heading>
  );
}
