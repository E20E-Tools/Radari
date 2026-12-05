import {
  cloneElement,
  isValidElement,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Link } from "@tanstack/react-router";
import { useRadarStore } from "@/lib/radar-store";
import { useI18n } from "@/lib/i18n";
import { RINGS } from "@/lib/radar-types";
import {
  colorValue,
  isDefaultHomeScreen,
  homeImageAllowed,
  safeHomeHttps,
  type HomeBlock,
  type HomeScreenId,
} from "@/lib/home-layout";
import { Button } from "@/components/ui/button";
import { HomePreviewContext, useHomeLayout, blockStyle } from "./home-layout-context";
import { LoginFrame } from "@/components/LoginFrame";
import { HomeFonts } from "./HomeFonts";
import { MENU_PAGES } from "@/lib/nav-menu";

const HomeRichText = lazy(() => import("./HomeRichText"));

export function HomeLink({
  href,
  children,
  style,
}: {
  href: string | undefined;
  children: ReactNode;
  style?: CSSProperties | undefined;
}) {
  if (href && MENU_PAGES.some((p) => p.to === href))
    return (
      <Button asChild style={style}>
        <Link to={href}>{children}</Link>
      </Button>
    );
  if (href && safeHomeHttps(href))
    return (
      <Button asChild style={style}>
        <a href={href} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      </Button>
    );
  return <span style={style}>{children}</span>;
}
export function CustomHomeBlock({ block, style }: { block: HomeBlock; style?: CSSProperties }) {
  const { items, categories } = useRadarStore();
  const { tx, tl } = useI18n();
  const p = block.props;
  const title = p.title;
  const text = p.text;
  const label = p.label;
  // Server-rendered text stays in place until the markdown chunk loads; on client-side
  // navigation the plain text shows for that moment.
  const rich = (
    <Suspense fallback={<p className="whitespace-pre-line">{text ?? ""}</p>}>
      <HomeRichText text={text ?? ""} />
    </Suspense>
  );
  switch (block.type) {
    case "heading": {
      const Heading = p.level ?? "h2";
      return (
        <Heading className="font-display text-2xl font-semibold" style={style}>
          {title}
        </Heading>
      );
    }
    case "text":
      return <div style={style}>{rich}</div>;
    case "button":
      return (
        <HomeLink href={p.href} style={style}>
          {label || title || tx("Open")}
        </HomeLink>
      );
    case "image":
      // An older outside image would be blocked by CSP img-src; show its description instead.
      if (!homeImageAllowed(p.src))
        return (
          <p className="text-sm text-muted-foreground" style={style}>
            {p.alt}
          </p>
        );
      return (
        <img
          src={p.src}
          alt={p.alt}
          className="h-auto max-w-full object-contain"
          loading="lazy"
          style={style}
        />
      );
    case "divider":
      return <hr className="border-border" style={style} />;
    case "spacer":
      return <div aria-hidden className="min-h-6" style={style} />;
    case "stats":
      return (
        <div className="grid grid-cols-2 gap-3" style={style}>
          {(p.stats === "sections"
            ? categories.map((c) => ({
                id: c.id,
                label: c.name,
                count: items.filter((i) => i.quadrant === c.id).length,
              }))
            : RINGS.map((r) => ({
                id: r,
                label: r,
                count: items.filter((i) => i.ring === r).length,
              }))
          ).map((s) => (
            <div key={s.id} className="border border-border bg-card p-3">
              <strong className="block text-2xl">{s.count}</strong>
              <span className="capitalize text-muted-foreground">{tl(s.label)}</span>
            </div>
          ))}
        </div>
      );
    case "latest":
      return (
        <div style={style}>
          <h2 className="font-semibold">{title || tx("Latest changes")}</h2>
          <ul>
            {items
              .filter((i) => i.status === "new" || i.status === "moved-in")
              .slice(0, p.limit ?? 5)
              .map((i) => (
                <li key={i.id}>
                  <Link to="/tech/$itemId" params={{ itemId: i.id }}>
                    {i.name}
                  </Link>
                </li>
              ))}
          </ul>
        </div>
      );
    case "callout":
    case "card":
      return (
        <div className="rounded-lg border border-border bg-card p-4" style={style}>
          <h2 className="font-semibold">{title}</h2>
          <div className="my-2">{rich}</div>
          {label && <HomeLink href={p.href}>{label}</HomeLink>}
        </div>
      );
    default:
      return null;
  }
}
export function HomeScreenLayout({
  screen,
  builtins,
  children,
  decorate,
}: {
  screen: HomeScreenId;
  builtins: Record<string, ReactNode>;
  children?: ReactNode;
  decorate?: (block: HomeBlock, content: ReactNode) => ReactNode;
}) {
  const { tx } = useI18n();
  const layout = useHomeLayout();
  const preview = useContext(HomePreviewContext);
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const update = () => setDark(document.documentElement.classList.contains("dark"));
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  if (!layout || ((!preview || preview.exact) && isDefaultHomeScreen(layout, screen)))
    return <>{children}</>;
  const config = layout.screens[screen];
  const isDark = preview?.dark ?? dark;
  const g = config.global;
  const style = {
    backgroundColor: colorValue(g.background, isDark),
    "--primary": colorValue(g.primary, isDark),
    "--accent": colorValue(g.accent, isDark),
    "--home-heading-font":
      g.headingFont && g.headingFont !== "theme" ? `"${g.headingFont}"` : undefined,
    "--font-sans": g.bodyFont && g.bodyFont !== "theme" ? `"${g.bodyFont}"` : undefined,
    "--font-display": g.headingFont && g.headingFont !== "theme" ? `"${g.headingFont}"` : undefined,
    fontFamily: g.bodyFont && g.bodyFont !== "theme" ? `"${g.bodyFont}"` : undefined,
    maxWidth: g.maxWidth,
    gap: g.spacing,
    "--home-radius": g.radius === undefined ? undefined : `${g.radius}px`,
  } as CSSProperties;
  const renderBlock = (block: HomeBlock) => {
    const content =
      block.type === "builtin" ? builtins[block.id] : <CustomHomeBlock block={block} />;
    if (content === null || content === undefined) return null;
    const styled = isValidElement<{ style?: CSSProperties }>(content)
      ? cloneElement(content, {
          style: {
            ...content.props.style,
            ...Object.fromEntries(
              Object.entries(blockStyle(block, isDark)).filter(([, value]) => value !== undefined),
            ),
          },
        })
      : content;
    const css = {
      "--home-desktop-span": block.desktop.span,
      "--home-tablet-span": block.tablet.span,
      "--home-mobile-span": block.mobile.span,
      "--home-desktop-align": block.desktop.align,
      "--home-tablet-align": block.tablet.align,
      "--home-mobile-align": block.mobile.align,
    } as CSSProperties;
    return (
      <div
        key={block.id}
        className="home-layout-block min-w-0"
        style={css}
        data-home-block={block.id}
        data-home-custom-background={Boolean(block.style.background)}
      >
        {(decorate ?? preview?.decorate)?.(block, styled) ?? styled}
      </div>
    );
  };
  const blocks = [...config.blocks]
    .sort((a, b) => a.order - b.order)
    .filter((b) => b.visible && !b.removed);
  const chart = blocks.find((b) => b.id === "radar-chart");
  const side = blocks.find((b) => b.id === "radar-list");
  const sharedRadarRow =
    screen === "radar" &&
    chart &&
    side &&
    chart.order === 2 &&
    side.order === 5 &&
    chart.desktop.span === 12 &&
    side.desktop.span === 3 &&
    [chart, side].every((b) => b.tablet.span === 12 && b.mobile.span === 12);
  const grid = (list: HomeBlock[], extra = "") => (
    <div
      className={`home-layout-grid ${extra}`}
      data-home-screen={screen}
      data-heading-font={Boolean(g.headingFont && g.headingFont !== "theme")}
      style={style}
      data-device={preview?.device}
      dir={preview ? "ltr" : undefined}
    >
      {list.map((block) => {
        if (!sharedRadarRow) return renderBlock(block);
        if (block.id === "radar-list") return null;
        if (block.id !== "radar-chart") return renderBlock(block);
        return (
          <div
            key="radar-row"
            className={`home-radar-row col-span-12 flex flex-col items-center gap-2 ${
              builtins["radar-list"]
                ? "lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start"
                : "lg:justify-center"
            }`}
          >
            {renderBlock(block)}
            {side && renderBlock(side)}
          </div>
        );
      })}
    </div>
  );
  if (screen === "entry") {
    const brand = blocks.filter((b) =>
      ["entry-logo", "entry-title", "entry-subtitle"].includes(b.id),
    );
    return (
      <>
        <HomeFonts layout={layout} screen={screen} />
        <LoginFrame brand={grid(brand, "crt-brand-lift mb-3 w-full text-center home-entry-brand")}>
          {grid(
            blocks.filter((b) => !brand.includes(b)),
            "home-entry-controls w-full px-1 py-2 text-center",
          )}
          {!blocks.some((b) => b.id === "entry-signin") && (
            <Link to="/auth" search={{ to: "/" }}>
              {tx("Sign in")}
            </Link>
          )}
        </LoginFrame>
      </>
    );
  }
  return (
    <>
      <HomeFonts layout={layout} screen={screen} />
      {grid(blocks, "home-radar mx-auto max-w-7xl px-4 py-4 sm:px-6")}
    </>
  );
}
