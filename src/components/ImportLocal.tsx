import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SettingRow, SettingsCard } from "@/components/manage/settings-ui";

const KEYS = { items: "radar-items-v1", cats: "radar-quadrants-v1", settings: "radar-settings-v1" };

function read(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/**
 * Legacy browser data: never written to the database directly. Admins download it as JSON
 * and bring it in through the normal, all-or-nothing import with its preview and confirmation.
 */
export function ImportLocal() {
  const { tx } = useI18n();
  const [count, setCount] = useState(0);
  useEffect(() => {
    const items = read(KEYS.items);
    setCount(Array.isArray(items) ? items.length : 0);
  }, []);
  if (!count) return null;

  const download = () => {
    const blob = new Blob(
      [
        JSON.stringify(
          { items: read(KEYS.items), categories: read(KEYS.cats), settings: read(KEYS.settings) },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "radar-browser-backup.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <SettingsCard title={tx("Old browser data")}>
      <SettingRow
        label={tx("{count} technologies saved in this browser", { count })}
        hint={tx(
          "Saved by an old version. Download them as JSON, then use the normal import to preview before applying.",
        )}
      >
        <Button size="sm" variant="outline" onClick={download}>
          <Download className="h-4 w-4" aria-hidden />
          {tx("Download JSON")}
        </Button>
      </SettingRow>
    </SettingsCard>
  );
}
