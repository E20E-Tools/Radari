import { useEffect } from "react";
import {
  homeScreenFonts,
  homeFontStylesheets,
  type HomeLayout,
  type HomeScreenId,
} from "@/lib/home-layout";

/** Loads the visible screen's fonts from the site itself, like the theme fonts. */
export function HomeFonts({ layout, screen }: { layout: HomeLayout; screen: HomeScreenId }) {
  const families = homeScreenFonts(layout, screen).join("|");
  useEffect(() => {
    if (!families) return;
    const id = `home-fonts-${families.replaceAll(/[^a-zA-Z]/g, "-")}`;
    const links = homeFontStylesheets(families.split("|")).map((href, i) => {
      const link = document.createElement("link");
      link.id = `${id}-${i}`;
      link.rel = "stylesheet";
      link.href = href;
      document.head.appendChild(link);
      return link;
    });
    return () => links.forEach((link) => link.remove());
  }, [families]);
  return null;
}
