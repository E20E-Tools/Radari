import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { SettingRow, SettingsCard, settingsInput } from "@/components/manage/settings-ui";
import { useRadarStore, useCategoryLabel } from "@/lib/radar-store";
import { RINGS, type RingId } from "@/lib/radar-types";
import {
  EMBED_SIZE,
  embedComplete,
  embedHeight,
  embedSnippet,
  embedUrl,
  type EmbedView,
} from "@/lib/embed-views";

const VIEW_LABEL: Record<EmbedView, string> = {
  radar: "Whole radar",
  quadrant: "One quadrant",
  ring: "One ring",
  tech: "One technology (card)",
};

/** Builds the iframe snippet for the public embed views; only public data is ever shown. */
export function EmbedWidget() {
  const { tx, t } = useI18n();
  const { items, categories } = useRadarStore();
  const label = useCategoryLabel();
  const [view, setView] = useState<EmbedView>("radar");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [size, setSize] = useState(EMBED_SIZE.fallback);
  const [quadrant, setQuadrant] = useState("");
  const [ring, setRing] = useState<RingId>("adopt");
  const [item, setItem] = useState("");
  const chosen = {
    view,
    theme,
    size,
    quadrant: quadrant || categories[0]?.id || "",
    ring,
    item,
  };
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const src = embedUrl(origin, chosen);
  const ready = embedComplete(chosen);
  const title =
    view === "quadrant"
      ? `Technology Radar — ${label(chosen.quadrant)}`
      : view === "ring"
        ? `Technology Radar — ${t(`ring.${ring}` as never)}`
        : view === "tech"
          ? `Technology Radar — ${items.find((i) => i.id === item)?.name ?? "technology"}`
          : "Technology Radar";
  const snippet = embedSnippet(src, chosen, title);
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="space-y-4">
      <SettingsCard
        title={tx("Embed widget")}
        description={tx(
          "Build a code snippet that shows public radar data on another site: the whole radar, one quadrant, one ring or a single technology card.",
        )}
      >
        <SettingRow label={tx("What to show")} htmlFor="embed-view">
          <select
            id="embed-view"
            className={settingsInput}
            value={view}
            onChange={(e) => setView(e.target.value as EmbedView)}
          >
            {(Object.keys(VIEW_LABEL) as EmbedView[]).map((v) => (
              <option key={v} value={v}>
                {tx(VIEW_LABEL[v])}
              </option>
            ))}
          </select>
        </SettingRow>
        {view === "quadrant" && (
          <SettingRow label={tx("Quadrant")} htmlFor="embed-quadrant">
            <select
              id="embed-quadrant"
              className={settingsInput}
              value={chosen.quadrant}
              onChange={(e) => setQuadrant(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {label(c.id)}
                </option>
              ))}
            </select>
          </SettingRow>
        )}
        {view === "ring" && (
          <SettingRow label={tx("Ring")} htmlFor="embed-ring">
            <select
              id="embed-ring"
              className={settingsInput}
              value={ring}
              onChange={(e) => setRing(e.target.value as RingId)}
            >
              {RINGS.map((r) => (
                <option key={r} value={r}>
                  {t(`ring.${r}` as never)}
                </option>
              ))}
            </select>
          </SettingRow>
        )}
        {view === "tech" && (
          <SettingRow
            label={tx("Technology")}
            hint={tx("Only technologies on the public radar can be embedded.")}
            htmlFor="embed-item"
          >
            <select
              id="embed-item"
              className={settingsInput}
              value={item}
              onChange={(e) => setItem(e.target.value)}
            >
              <option value="">{tx("Choose a technology")}</option>
              {sorted.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </SettingRow>
        )}
        <SettingRow
          label={tx("Theme")}
          hint={tx("Colours of the embedded view.")}
          htmlFor="embed-theme"
        >
          <select
            id="embed-theme"
            className={settingsInput}
            value={theme}
            onChange={(e) => setTheme(e.target.value === "dark" ? "dark" : "light")}
          >
            <option value="light">{tx("Light")}</option>
            <option value="dark">{tx("Dark")}</option>
          </select>
        </SettingRow>
        {view !== "tech" && (
          <SettingRow
            label={tx("Size")}
            hint={tx("Width in pixels, 240 to 1600.")}
            htmlFor="embed-size"
          >
            <input
              id="embed-size"
              type="number"
              min={EMBED_SIZE.min}
              max={EMBED_SIZE.max}
              className={settingsInput}
              value={size}
              onChange={(e) =>
                setSize(
                  Math.max(
                    EMBED_SIZE.min,
                    Math.min(EMBED_SIZE.max, Number(e.target.value) || EMBED_SIZE.fallback),
                  ),
                )
              }
            />
          </SettingRow>
        )}
        <SettingRow label={tx("Code")} hint={tx("Paste this into the other page.")} wide>
          {ready ? (
            <div className="space-y-2">
              <pre className="overflow-auto whitespace-pre-wrap break-all rounded-md border border-border bg-muted p-2 text-xs">
                {snippet}
              </pre>
              <Button
                variant="outline"
                onClick={() =>
                  void navigator.clipboard
                    .writeText(snippet)
                    .then(() => toast.success(tx("Embed code copied.")))
                    .catch(() => toast.error(tx("Could not copy. Select the code instead.")))
                }
              >
                {tx("Copy code")}
              </Button>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {tx("Choose what to show to get the code.")}
            </p>
          )}
        </SettingRow>
      </SettingsCard>
      {ready && (
        <SettingsCard layout="stack" title={tx("Preview")}>
          <iframe
            title={tx("Embed preview")}
            src={src}
            className="w-full rounded-md border border-border"
            height={Math.min(720, embedHeight(chosen))}
          />
        </SettingsCard>
      )}
    </div>
  );
}
