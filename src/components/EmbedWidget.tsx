import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { Button } from "./ui/button";
import { SettingRow, SettingsCard, settingsInput } from "@/components/manage/settings-ui";
export function EmbedWidget() {
  const { tx } = useI18n();
  const [theme, setTheme] = useState("light");
  const [size, setSize] = useState(600);
  const src = `${typeof window === "undefined" ? "" : window.location.origin}/embed?theme=${theme}&size=${size}`;
  const snippet = `<iframe src="${src}" width="${size}" height="${size + 100}" title="Technology Radar" loading="lazy"></iframe>`;
  return (
    <div className="space-y-4">
      <SettingsCard
        title={tx("Embed widget")}
        description={tx("Build a code snippet that shows the public radar on another site.")}
      >
        <SettingRow
          label={tx("Theme")}
          hint={tx("Colours of the embedded radar.")}
          htmlFor="embed-theme"
        >
          <select
            id="embed-theme"
            className={settingsInput}
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
          >
            <option value="light">{tx("Light")}</option>
            <option value="dark">{tx("Dark")}</option>
          </select>
        </SettingRow>
        <SettingRow
          label={tx("Size")}
          hint={tx("Width in pixels, 240 to 1600.")}
          htmlFor="embed-size"
        >
          <input
            id="embed-size"
            type="number"
            min={240}
            max={1600}
            className={settingsInput}
            value={size}
            onChange={(e) => setSize(Math.max(240, Math.min(1600, Number(e.target.value))))}
          />
        </SettingRow>
        <SettingRow label={tx("Code")} hint={tx("Paste this into the other page.")} wide>
          <div className="space-y-2">
            <pre className="overflow-auto whitespace-pre-wrap rounded-md border border-border bg-muted p-2 text-xs">
              {snippet}
            </pre>
            <Button variant="outline" onClick={() => navigator.clipboard.writeText(snippet)}>
              {tx("Copy code")}
            </Button>
          </div>
        </SettingRow>
      </SettingsCard>
      <SettingsCard layout="stack" title={tx("Preview")}>
        <iframe
          title={tx("Embed preview")}
          src={src}
          className="w-full rounded-md border border-border"
          height={400}
        />
      </SettingsCard>
    </div>
  );
}
