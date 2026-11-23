import type { ReactNode } from "react";

/** Content titles share typography without changing each page's surrounding controls. */
export function PageHeading({
  children,
  level = 1,
  className = "",
  inheritColor = false,
}: {
  children: ReactNode;
  level?: 1 | 2;
  className?: string;
  /** On a coloured band: keep the band's text colour instead of the theme foreground. */
  inheritColor?: boolean;
}) {
  const Heading = level === 2 ? "h2" : "h1";
  return (
    <Heading
      className={`min-w-0 max-w-full break-words font-display text-2xl font-semibold leading-normal tracking-normal ${inheritColor ? "" : "text-foreground"} [overflow-wrap:anywhere] ${className}`}
    >
      {children}
    </Heading>
  );
}
