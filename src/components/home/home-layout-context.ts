import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { useRadarStore } from "@/lib/radar-store";
import {
  colorValue,
  publishedHomeLayout,
  type HomeBlock,
  type HomeLayout,
  type HomeScreenId,
} from "@/lib/home-layout";
export const HomePreviewContext = createContext<{
  layout: HomeLayout;
  device: "desktop" | "tablet" | "mobile";
  dark: boolean;
  decorate?: ((block: HomeBlock, content: ReactNode) => ReactNode) | undefined;
  exact?: boolean | undefined;
} | null>(null);
export function useHomeLayout() {
  const { homeLayout } = useRadarStore();
  const preview = useContext(HomePreviewContext);
  return preview?.layout ?? publishedHomeLayout(homeLayout);
}
export function useHomeBlockProps(screen: HomeScreenId, id: string) {
  return useHomeLayout()?.screens[screen].blocks.find((b) => b.id === id)?.props ?? {};
}
export function useHomeBlockVisible(screen: HomeScreenId, id: string) {
  const b = useHomeLayout()?.screens[screen].blocks.find((b) => b.id === id);
  return !b || (b.visible && !b.removed);
}
export function blockStyle(block: HomeBlock, dark: boolean): CSSProperties {
  const s = block.style;
  const fg = colorValue(s.color, dark);
  const bg = colorValue(s.background, dark);
  const font = s.font && s.font !== "theme" ? `"${s.font}"` : undefined;
  const buttonLike =
    block.type === "button" ||
    (block.type === "builtin" &&
      ["entry-signin", "entry-guest", "welcome-explore"].includes(block.id));
  return {
    "--card": bg,
    "--primary": buttonLike ? bg : undefined,
    "--card-foreground": fg,
    "--foreground": fg,
    "--muted-foreground": fg,
    "--primary-foreground": buttonLike ? fg : undefined,
    "--border": colorValue(s.borderColor, dark),
    "--font-sans": font,
    "--font-display": font,
    "--font-brand": font,
    "--home-heading-font": font,
    "--home-block-font": font,
    backgroundColor: colorValue(s.background, dark),
    color: colorValue(s.color, dark),
    borderColor: colorValue(s.borderColor, dark),
    borderStyle: s.borderWidth === undefined ? undefined : "solid",
    borderWidth: s.borderWidth,
    borderRadius: s.radius,
    boxShadow: s.shadow ? `var(--home-shadow-${s.shadow})` : undefined,
    padding: s.padding,
    margin: s.margin,
    fontFamily: s.font && s.font !== "theme" ? `"${s.font}"` : undefined,
    fontSize: s.fontSize,
    fontWeight: s.fontWeight,
    textAlign: s.textAlign,
    width: s.width ? `min(100%, ${s.width}px)` : undefined,
    minHeight: s.height,
    maxWidth: "100%",
    overflowWrap: "anywhere",
  } as CSSProperties;
}
