import { MenuEditor } from "@/components/MenuEditor";
import { AppearanceSettings, BrandingSettings } from "@/components/appearance/AppearanceSettings";
import { useAuth } from "@/lib/auth";

/** Settings → Appearance: all themes, colours, fonts, styles and brand in one page. */
export function AppearanceSection() {
  return <AppearanceSettings />;
}

export function NavigationSection() {
  const { isAdmin } = useAuth();
  return isAdmin ? <MenuEditor /> : null;
}

/** Settings → General & branding: site name, logo, footer credit and About. */
export function BrandingSection() {
  return <BrandingSettings />;
}
