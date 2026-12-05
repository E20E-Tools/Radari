import { fontHref } from "./theme-fonts";
import { z } from "zod";
import { MENU_PAGES } from "./nav-menu";
import { isValidLogoValue } from "./brand-logo";
import { backendOrigin } from "./page-security";

export const HOME_SCREENS = ["entry", "welcome", "radar"] as const;
export type HomeScreenId = (typeof HOME_SCREENS)[number];
/**
 * Screens an admin can edit. The welcome screen is retired from the site: the home page
 * goes straight from the entry screen to the radar. Stored layouts still carry it because
 * the live database validator (home_layout_valid) requires entry+welcome+radar, so the
 * data model keeps it for input compatibility.
 */
export const EDITABLE_HOME_SCREENS = ["entry", "radar"] as const;
export const HOME_FONTS = [
  "theme",
  "Space Grotesk",
  "DM Sans",
  "Nunito",
  "IBM Plex Mono",
  "Playfair Display",
  "Alexandria",
  "Geist",
  "Sora",
  "JetBrains Mono",
  "Orbitron",
] as const;
/** Request only portable web fonts used by the visible screen, never hidden/removed blocks. */
export function homeScreenFonts(layout: HomeLayout, screen: HomeScreenId): string[] {
  const s = layout.screens[screen];
  return [
    ...new Set([
      s.global.bodyFont,
      s.global.headingFont,
      ...s.blocks.filter((b) => b.visible && !b.removed).map((b) => b.style.font),
    ]),
  ]
    .filter((f): f is Exclude<(typeof HOME_FONTS)[number], "theme"> =>
      Boolean(f && f !== "theme" && HOME_FONTS.includes(f)),
    )
    .sort();
}
/** The site's own stylesheets for the given families (served from public/fonts/). */
export function homeFontStylesheets(fonts: string[]): string[] {
  return fonts.map(fontHref).filter((h): h is string => h !== null);
}
export const HOME_TOKENS = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "primary",
  "primary-foreground",
  "accent",
  "accent-foreground",
  "muted",
  "muted-foreground",
  "border",
  "destructive",
] as const;
export const CUSTOM_BLOCKS = [
  "heading",
  "text",
  "button",
  "image",
  "card",
  "stats",
  "latest",
  "callout",
  "divider",
  "spacer",
] as const;
export const BUILTIN_BLOCKS = {
  entry: [
    "entry-logo",
    "entry-title",
    "entry-subtitle",
    "entry-choice",
    "entry-signin",
    "entry-guest",
  ],
  welcome: [
    "welcome-icon",
    "welcome-title",
    "welcome-intro",
    "ring-adopt",
    "ring-trial",
    "ring-assess",
    "ring-hold",
    "welcome-sections",
    "welcome-latest",
    "welcome-explore",
  ],
  radar: [
    "radar-banner",
    "radar-filters",
    "radar-chart",
    "radar-timeline",
    "radar-legend",
    "radar-list",
  ],
} as const;
export const CRITICAL_BLOCKS = ["entry-signin", "entry-guest", "radar-chart"];
export const HOME_LIMITS = { blocks: 60, title: 160, text: 4000, url: 1000, history: 20 } as const;
const plain = (max: number) =>
  z
    .string()
    .max(max)
    .refine(
      (v) => !/[<>]/.test(v) && ![...v].some((c) => c.charCodeAt(0) < 9),
      "Raw HTML is not allowed",
    );
export function safeHomeHttps(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password && !/[<>\s]/.test(value);
  } catch {
    return false;
  }
}
/**
 * Images load only from this site or the backend's file storage, matching CSP img-src
 * (review 2026-12-04 S-4). Reading stays lenient so a saved layout with an older outside image
 * still loads; saving rejects it and the page shows its alt text instead.
 */
export function homeImageAllowed(
  src: string | undefined,
  backend: string | null = backendOrigin(),
): boolean {
  if (!src) return true;
  if (src.startsWith("/brand/")) return isValidLogoValue(src);
  if (!safeHomeHttps(src)) return false;
  const u = new URL(src);
  return backend ? u.origin === backend : /\.supabase\.co$/i.test(u.hostname);
}
export const HOME_IMAGE_SOURCE_ERROR =
  "Images must be a branding image or a file from this site's storage";
/** Throws when any image block points outside the allowed image sources. */
export function assertHomeImagesAllowed(
  layout: HomeLayout,
  backend: string | null = backendOrigin(),
): void {
  for (const screen of HOME_SCREENS)
    for (const b of layout.screens[screen].blocks)
      if (!homeImageAllowed(b.props.src, backend)) throw new Error(HOME_IMAGE_SOURCE_ERROR);
}
const link = z
  .string()
  .max(HOME_LIMITS.url)
  .refine(
    (s) => s === "" || MENU_PAGES.some((p) => p.to === s) || safeHomeHttps(s),
    "Choose a listed page or an https link",
  );
const image = z
  .string()
  .max(HOME_LIMITS.url)
  .refine(
    (s) => s === "" || (s.startsWith("/brand/") && isValidLogoValue(s)) || safeHomeHttps(s),
    "Choose a branding image or an https URL from this site's storage",
  );
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const colorSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("token"), token: z.enum(HOME_TOKENS) }).strict(),
  z.object({ mode: z.literal("custom"), light: hex, dark: hex }).strict(),
]);
export type HomeColor = z.infer<typeof colorSchema>;
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const alignment = z.enum(["start", "center", "end", "stretch"]);
const track = z.object({ span: int(1, 12), align: alignment }).strict();
const styleSchema = z
  .object({
    background: colorSchema.optional(),
    color: colorSchema.optional(),
    borderColor: colorSchema.optional(),
    borderWidth: int(0, 12).optional(),
    radius: int(0, 64).optional(),
    shadow: z.enum(["none", "small", "medium", "large"]).optional(),
    padding: int(0, 96).optional(),
    margin: int(0, 64).optional(),
    font: z.enum(HOME_FONTS).optional(),
    fontSize: int(10, 96).optional(),
    fontWeight: z.enum(["400", "500", "600", "700", "800"]).optional(),
    textAlign: z.enum(["start", "center", "end"]).optional(),
    width: int(44, 1600).optional(),
    height: int(44, 1600).optional(),
  })
  .strict();
const propsSchema = z
  .object({
    title: plain(160).optional(),
    titleAr: plain(160).optional(),
    text: plain(4000).optional(),
    textAr: plain(4000).optional(),
    label: plain(160).optional(),
    labelAr: plain(160).optional(),
    href: link.optional(),
    src: image.optional(),
    alt: plain(160).optional(),
    stats: z.enum(["rings", "sections"]).optional(),
    limit: int(1, 20).optional(),
    level: z.enum(["h1", "h2", "h3"]).optional(),
  })
  .strict();
const blockSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{0,79}$/),
    type: z.enum(["builtin", ...CUSTOM_BLOCKS]),
    visible: z.boolean(),
    removed: z.boolean(),
    order: int(0, 59),
    desktop: track,
    tablet: track,
    mobile: track,
    style: styleSchema,
    props: propsSchema,
  })
  .strict()
  .superRefine((b, ctx) => {
    if (b.type === "image" && (!b.props.src || !b.props.alt?.trim()))
      ctx.addIssue({ code: "custom", message: "Images need a URL and alt text" });
  });
export type HomeBlock = z.infer<typeof blockSchema>;
const globalSchema = z
  .object({
    background: colorSchema.optional(),
    primary: colorSchema.optional(),
    accent: colorSchema.optional(),
    headingFont: z.enum(HOME_FONTS).optional(),
    bodyFont: z.enum(HOME_FONTS).optional(),
    maxWidth: int(320, 1920).optional(),
    spacing: int(0, 64).optional(),
    radius: int(0, 64).optional(),
  })
  .strict();
export type HomeGlobal = z.infer<typeof globalSchema>;
const screenSchema = z
  .object({ global: globalSchema, blocks: z.array(blockSchema).max(60) })
  .strict();
export const homeLayoutSchema = z
  .object({
    schema: z.literal(1),
    screens: z.object({ entry: screenSchema, welcome: screenSchema, radar: screenSchema }).strict(),
  })
  .strict()
  .superRefine((layout, ctx) => {
    for (const screen of HOME_SCREENS) {
      const blocks = layout.screens[screen].blocks;
      if (new Set(blocks.map((b) => b.id)).size !== blocks.length)
        ctx.addIssue({ code: "custom", message: "Block IDs must be unique" });
      const expected: readonly string[] = BUILTIN_BLOCKS[screen];
      for (const b of blocks) {
        if (b.type === "builtin" ? !expected.includes(b.id) : expected.includes(b.id))
          ctx.addIssue({ code: "custom", message: "Unknown built-in block" });
      }
      if (expected.some((id) => !blocks.some((b) => b.id === id && b.type === "builtin")))
        ctx.addIssue({ code: "custom", message: "Built-ins must be retained in the removed tray" });
    }
  });
export type HomeLayout = z.infer<typeof homeLayoutSchema>;
export function sanitizeHomeLayout(value: unknown): HomeLayout {
  return homeLayoutSchema.parse(value);
}
export function defaultHomeLayout(): HomeLayout {
  const make = (screen: HomeScreenId) => ({
    global: {},
    blocks: BUILTIN_BLOCKS[screen].map((id, order): HomeBlock => ({
      id,
      type: "builtin",
      visible: id !== "radar-timeline",
      removed: false,
      order,
      desktop: {
        span: id.startsWith("ring-")
          ? 3
          : ["welcome-sections", "welcome-latest"].includes(id)
            ? 6
            : id === "radar-list"
              ? 3
              : 12,
        align: "stretch",
      },
      tablet: {
        span: id.startsWith("ring-")
          ? 3
          : ["welcome-sections", "welcome-latest"].includes(id)
            ? 6
            : 12,
        align: "stretch",
      },
      mobile: { span: id.startsWith("ring-") ? 6 : 12, align: "stretch" },
      style: {},
      props: {},
    })),
  });
  return {
    schema: 1,
    screens: { entry: make("entry"), welcome: make("welcome"), radar: make("radar") },
  };
}
export function publishedHomeLayout(config: unknown): HomeLayout | null {
  if (!config || typeof config !== "object") return null;
  const value = "published" in config ? config.published : config;
  const result = homeLayoutSchema.safeParse(value);
  return result.success ? result.data : null;
}
export function publicHomePayload(config: unknown): HomeLayout | null {
  return publishedHomeLayout(config);
}
export function effectiveHomeLayout(config: unknown): HomeLayout {
  return publishedHomeLayout(config) ?? defaultHomeLayout();
}
export function isDefaultHomeScreen(layout: HomeLayout, screen: HomeScreenId): boolean {
  return (
    JSON.stringify(layout.screens[screen]) === JSON.stringify(defaultHomeLayout().screens[screen])
  );
}
export function colorValue(color: HomeColor | undefined, dark: boolean): string | undefined {
  return color?.mode === "token"
    ? `var(--${color.token})`
    : color
      ? dark
        ? color.dark
        : color.light
      : undefined;
}
export function contrastRatio(a: string, b: string): number {
  const luminance = (hex: string) => {
    const rgb = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
    return (rgb[0] ?? 0) * 0.2126 + (rgb[1] ?? 0) * 0.7152 + (rgb[2] ?? 0) * 0.0722;
  };
  const x = luminance(a),
    y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function moveHomeBlock(
  layout: HomeLayout,
  screen: HomeScreenId,
  id: string,
  index: number,
): HomeLayout {
  const blocks = [...layout.screens[screen].blocks].sort((a, b) => a.order - b.order);
  const current = blocks.findIndex((b) => b.id === id);
  if (current < 0) return layout;
  const [block] = blocks.splice(current, 1);
  if (!block) return layout;
  blocks.splice(Math.max(0, Math.min(blocks.length, index)), 0, block);
  return {
    ...layout,
    screens: {
      ...layout.screens,
      [screen]: { ...layout.screens[screen], blocks: blocks.map((b, order) => ({ ...b, order })) },
    },
  };
}
export interface HomeVersion {
  id: string;
  actor: string;
  actorName?: string | null;
  at: string;
  layout: HomeLayout;
}
export interface HomeConfig {
  draft: HomeLayout | null;
  published: HomeLayout | null;
  history: HomeVersion[];
}
export const emptyHomeConfig = (): HomeConfig => ({ draft: null, published: null, history: [] });
