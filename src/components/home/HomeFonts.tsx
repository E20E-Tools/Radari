import { useEffect } from "react";
import {
  homeScreenFonts,
  homeFontStylesheet,
  type HomeLayout,
  type HomeScreenId,
} from "@/lib/home-layout";

/** Uses the same CSP-approved stylesheet origin as the site's theme fonts. */
export function HomeFonts({ layout, screen }: { layout: HomeLayout; screen: HomeScreenId }) {
  const families = homeScreenFonts(layout, screen).join("|");
  useEffect(() => {
    if (!families) return;
    const id = `home-fonts-${families.replaceAll(/[^a-zA-Z]/g, "-")}`;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = homeFontStylesheet(families.split("|"));
    document.head.appendChild(link);
    return () => link.remove();
  }, [families]);
  return null;
}
