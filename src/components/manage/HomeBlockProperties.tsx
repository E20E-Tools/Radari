import { useI18n } from "@/lib/i18n";
import { type ChangeEvent } from "react";
import {
  HOME_FONTS,
  HOME_IMAGE_SOURCE_ERROR,
  HOME_TOKENS,
  colorSchema,
  homeImageAllowed,
  contrastRatio,
  type HomeBlock,
  type HomeColor,
  type HomeGlobal,
} from "@/lib/home-layout";
import { MENU_PAGES } from "@/lib/nav-menu";
import { Button } from "@/components/ui/button";
const field =
  "min-h-10 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm text-foreground";
export function HomeColorControl({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: HomeColor | undefined;
  onChange: (v: HomeColor | undefined) => void;
}) {
  const { tx } = useI18n();
  const mode = value?.mode ?? "inherit";
  const updateHex = (key: "light" | "dark", raw: string) => {
    const next = {
      mode: "custom",
      light: value?.mode === "custom" ? value.light : "#ffffff",
      dark: value?.mode === "custom" ? value.dark : "#111111",
      [key]: raw,
    };
    const parsed = colorSchema.safeParse(next);
    if (parsed.success) onChange(parsed.data);
  };
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium">{label}</legend>
      <select
        aria-label={`${label} mode`}
        className={field}
        value={mode}
        onChange={(e) =>
          onChange(
            e.target.value === "inherit"
              ? undefined
              : e.target.value === "token"
                ? { mode: "token", token: "background" }
                : { mode: "custom", light: "#ffffff", dark: "#111111" },
          )
        }
      >
        <option value="inherit">{tx("Inherit")}</option>
        <option value="token">{tx("Theme token")}</option>
        <option value="custom">{tx("Custom light / dark")}</option>
      </select>
      {value?.mode === "token" && (
        <select
          aria-label={`${label} token`}
          className={field}
          value={value.token}
          onChange={(e) =>
            onChange({ mode: "token", token: e.target.value as (typeof HOME_TOKENS)[number] })
          }
        >
          {HOME_TOKENS.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      )}
      {value?.mode === "custom" &&
        (["light", "dark"] as const).map((key) => (
          <label key={key} className="flex items-center gap-2 text-xs capitalize">
            {key}
            <input
              aria-label={`${label} ${key} picker`}
              type="color"
              value={value[key]}
              onChange={(e) => updateHex(key, e.target.value)}
              className="h-8 w-8 shrink-0 cursor-pointer border border-border"
            />
            <input
              aria-label={`${label} ${key} hex`}
              defaultValue={value[key]}
              key={value[key]}
              onBlur={(e) => updateHex(key, e.target.value)}
              maxLength={7}
              className={field}
            />
          </label>
        ))}
    </fieldset>
  );
}
function Numeric({
  label,
  value,
  onChange,
  min = 0,
  max = 96,
}: {
  label: string;
  value: number | undefined;
  onChange: (v: number | undefined) => void;
  min?: number;
  max?: number;
}) {
  const { tx } = useI18n();
  return (
    <label className="block text-xs font-medium">
      {label}
      <input
        aria-label={label}
        type="number"
        min={min}
        max={max}
        className={`${field} mt-1`}
        value={value ?? ""}
        placeholder={tx("Inherit")}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (!e.target.value) onChange(undefined);
          else if (Number.isInteger(n) && n >= min && n <= max) onChange(n);
        }}
      />
    </label>
  );
}
export function HomeGlobalProperties({
  value,
  onChange,
}: {
  value: HomeGlobal;
  onChange: (v: HomeGlobal) => void;
}) {
  const { tx } = useI18n();
  const set = <K extends keyof HomeGlobal>(key: K, v: HomeGlobal[K]) =>
    onChange({ ...value, [key]: v });
  return (
    <div className="space-y-4">
      <h3 className="font-semibold">{tx("Screen appearance")}</h3>
      {(["background", "primary", "accent"] as const).map((k) => (
        <HomeColorControl
          key={k}
          label={tx("Page {k}", { k })}
          value={value[k]}
          onChange={(v) => set(k, v)}
        />
      ))}
      {(["headingFont", "bodyFont"] as const).map((k) => (
        <label className="block text-xs" key={k}>
          {k === "headingFont" ? tx("Heading font") : tx("Body font")}
          <select
            aria-label={k}
            className={field}
            value={value[k] ?? "theme"}
            onChange={(e) => set(k, e.target.value as HomeGlobal[typeof k])}
          >
            {HOME_FONTS.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
        </label>
      ))}
      <Numeric
        label={tx("Container max width")}
        value={value.maxWidth}
        min={320}
        max={1920}
        onChange={(v) => set("maxWidth", v)}
      />
      <Numeric
        label={tx("Spacing scale")}
        value={value.spacing}
        max={64}
        onChange={(v) => set("spacing", v)}
      />
      <Numeric
        label={tx("Screen corner radius")}
        value={value.radius}
        max={64}
        onChange={(v) => set("radius", v)}
      />
    </div>
  );
}
export function HomeBlockProperties({
  block,
  device,
  onChange,
  onUpload,
}: {
  block: HomeBlock;
  device: "desktop" | "tablet" | "mobile";
  onChange: (v: HomeBlock) => void;
  onUpload: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  const { tx, tl } = useI18n();
  const setStyle = <K extends keyof HomeBlock["style"]>(key: K, v: HomeBlock["style"][K]) =>
    onChange({ ...block, style: { ...block.style, [key]: v } });
  const setProp = <K extends keyof HomeBlock["props"]>(key: K, v: HomeBlock["props"][K]) =>
    onChange({ ...block, props: { ...block.props, [key]: v } });
  const hasContrast =
    block.style.color?.mode === "custom" && block.style.background?.mode === "custom";
  return (
    <div className="space-y-4">
      <h3 className="break-words font-semibold">{block.id}</h3>
      <fieldset>
        <legend className="mb-2 text-xs font-medium capitalize">
          {tx("{device} layout", { device: tl(device) })}
        </legend>
        <Numeric
          label={tx("Column span")}
          value={block[device].span}
          min={1}
          max={12}
          onChange={(v) => v && onChange({ ...block, [device]: { ...block[device], span: v } })}
        />
        <select
          aria-label={tx("Block alignment")}
          className={`${field} mt-2`}
          value={block[device].align}
          onChange={(e) =>
            onChange({
              ...block,
              [device]: {
                ...block[device],
                align: e.target.value as HomeBlock[typeof device]["align"],
              },
            })
          }
        >
          {["start", "center", "end", "stretch"].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
      </fieldset>
      <details open>
        <summary className="cursor-pointer font-medium">{tx("Content")}</summary>
        <div className="mt-3 space-y-3">
          {(["title", "text", "label"] as const).map((k) => (
            <label key={k} className="block text-xs">
              {
                {
                  title: tx("Title (English)"),
                  text: tx("Text (English)"),
                  label: tx("Button label (English)"),
                }[k]
              }
              <textarea
                aria-label={k}
                maxLength={k.startsWith("text") ? 4000 : 160}
                className={`${field} mt-1`}
                rows={k.startsWith("text") ? 3 : 1}
                value={block.props[k] ?? ""}
                onChange={(e) => setProp(k, e.target.value)}
              />
            </label>
          ))}
          {block.type !== "builtin" && (
            <>
              <label className="block text-xs">
                {tx("Destination")}
                <select
                  aria-label={tx("Internal destination")}
                  className={field}
                  value={MENU_PAGES.some((p) => p.to === block.props.href) ? block.props.href : ""}
                  onChange={(e) => setProp("href", e.target.value)}
                >
                  <option value="">{tx("External / none")}</option>
                  {MENU_PAGES.map((p) => (
                    <option key={p.to} value={p.to}>
                      {p.en}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={tx("Destination URL")}
                  placeholder="https://"
                  className={`${field} mt-1`}
                  maxLength={1000}
                  value={block.props.href ?? ""}
                  onChange={(e) => setProp("href", e.target.value)}
                />
              </label>
              {block.type === "image" && (
                <>
                  <label className="block text-xs">
                    {tx("Image URL")}
                    <input
                      aria-label={tx("Image URL")}
                      className={field}
                      value={block.props.src ?? ""}
                      onChange={(e) => setProp("src", e.target.value)}
                    />
                  </label>
                  {!homeImageAllowed(block.props.src) && (
                    <p role="alert" className="text-xs text-destructive">
                      {tx(HOME_IMAGE_SOURCE_ERROR)}
                    </p>
                  )}
                  <label className="block text-xs">
                    {tx("Alt text (required)")}
                    <input
                      aria-label={tx("Alt text")}
                      maxLength={160}
                      className={field}
                      value={block.props.alt ?? ""}
                      onChange={(e) => setProp("alt", e.target.value)}
                    />
                  </label>
                  <label className="block text-xs">
                    {tx("Upload PNG / JPEG / WebP")}
                    <input
                      aria-label={tx("Upload block image")}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={onUpload}
                      className="mt-2 w-full text-xs"
                    />
                  </label>
                </>
              )}
              {block.type === "stats" && (
                <select
                  aria-label={tx("Stats source")}
                  className={field}
                  value={block.props.stats ?? "rings"}
                  onChange={(e) => setProp("stats", e.target.value as "rings" | "sections")}
                >
                  <option value="rings">{tx("Ring counts")}</option>
                  <option value="sections">{tx("Section counts")}</option>
                </select>
              )}
              {block.type === "latest" && (
                <Numeric
                  label={tx("Latest changes count")}
                  value={block.props.limit ?? 5}
                  min={1}
                  max={20}
                  onChange={(v) => setProp("limit", v)}
                />
              )}
              {block.type === "heading" && (
                <select
                  aria-label={tx("Heading level")}
                  className={field}
                  value={block.props.level ?? "h2"}
                  onChange={(e) => setProp("level", e.target.value as "h1" | "h2" | "h3")}
                >
                  <option>h1</option>
                  <option>h2</option>
                  <option>h3</option>
                </select>
              )}
            </>
          )}
        </div>
      </details>
      <details open>
        <summary className="cursor-pointer font-medium">{tx("Style")}</summary>
        <div className="mt-3 space-y-3">
          {(["background", "color", "borderColor"] as const).map((k) => (
            <HomeColorControl
              key={k}
              label={k}
              value={block.style[k]}
              onChange={(v) => setStyle(k, v)}
            />
          ))}
          {hasContrast &&
            (["light", "dark"] as const).map((mode) => {
              const fg = block.style.color,
                bg = block.style.background;
              if (fg?.mode !== "custom" || bg?.mode !== "custom") return null;
              const ratio = contrastRatio(fg[mode], bg[mode]);
              return ratio < 4.5 ? (
                <p key={mode} role="status" className="text-xs text-warning">
                  {tx("WCAG {mode}: {v}:1 — below 4.5:1.", { mode, v: ratio.toFixed(2) })}
                </p>
              ) : null;
            })}
          <div className="grid grid-cols-2 gap-2">
            {(
              ["borderWidth", "radius", "padding", "margin", "fontSize", "width", "height"] as const
            ).map((k) => (
              <Numeric
                key={k}
                label={k}
                value={block.style[k]}
                min={k === "fontSize" ? 10 : ["width", "height"].includes(k) ? 44 : 0}
                max={
                  k === "borderWidth"
                    ? 12
                    : ["radius", "margin"].includes(k)
                      ? 64
                      : ["width", "height"].includes(k)
                        ? 1600
                        : 96
                }
                onChange={(v) => setStyle(k, v)}
              />
            ))}
          </div>
          <label className="block text-xs">
            {tx("Font")}
            <select
              aria-label={tx("Block font")}
              className={field}
              value={block.style.font ?? "theme"}
              onChange={(e) => setStyle("font", e.target.value as HomeBlock["style"]["font"])}
            >
              {HOME_FONTS.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs">
            {tx("Weight")}
            <select
              aria-label={tx("Font weight")}
              className={field}
              value={block.style.fontWeight ?? "400"}
              onChange={(e) =>
                setStyle("fontWeight", e.target.value as HomeBlock["style"]["fontWeight"])
              }
            >
              {["400", "500", "600", "700", "800"].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs">
            {tx("Text alignment")}
            <select
              aria-label={tx("Text alignment")}
              className={field}
              value={block.style.textAlign ?? "start"}
              onChange={(e) =>
                setStyle("textAlign", e.target.value as HomeBlock["style"]["textAlign"])
              }
            >
              {["start", "center", "end"].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs">
            {tx("Shadow")}
            <select
              aria-label={tx("Shadow")}
              className={field}
              value={block.style.shadow ?? "none"}
              onChange={(e) => setStyle("shadow", e.target.value as HomeBlock["style"]["shadow"])}
            >
              {["none", "small", "medium", "large"].map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <Button variant="outline" onClick={() => onChange({ ...block, style: {} })}>
            {tx("Clear style overrides")}
          </Button>
        </div>
      </details>
    </div>
  );
}
