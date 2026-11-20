import type { ReactNode } from "react";

/** Content titles share typography without changing each page's surrounding controls. */
export function PageHeading({
  children,
  level = 1,
  className = "",
}: {
  children: ReactNode;
  level?: 1 | 2;
  className?: string;
}) {
  const Heading = level === 2 ? "h2" : "h1";
  return (
    <Heading
      className={`min-w-0 max-w-full break-words font-display text-2xl font-semibold leading-normal tracking-normal text-foreground [overflow-wrap:anywhere] ${className}`}
    >
      {children}
    </Heading>
  );
}
