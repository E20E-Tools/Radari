import { useI18n } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { Save, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useRadarStore } from "@/lib/radar-store";
import { isGuestEntryEnabled } from "@/lib/guest-access";
import { useDraftGuard } from "@/components/manage/unsaved-context";
import { SettingRow, SettingsActions, SettingsCard } from "@/components/manage/settings-ui";

export function GuestAccessSettings() {
  const { tx } = useI18n();
  const { settings, setSettings } = useRadarStore();
  const saved = isGuestEntryEnabled(settings.guestEntryEnabled);
  const [enabled, setEnabled] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [base, setBase] = useState(saved);
  // Follow outside changes only while there is no unsaved choice.
  useEffect(() => {
    if (enabled === base) {
      setEnabled(saved);
      setBase(saved);
    }
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps
  useDraftGuard("guest-entry", enabled !== base, () => {
    setEnabled(saved);
    setBase(saved);
  });
  const save = async () => {
    setBusy(true);
    setMessage("");
    try {
      const ok = await setSettings({ ...settings, guestEntryEnabled: enabled });
      if (ok) setBase(enabled);
      setMessage(
        ok
          ? tx("Saved {v}", { v: new Date().toLocaleTimeString() })
          : "Not saved — your choice is kept.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <SettingsCard
      icon={UserRound}
      title={tx("Guest entry")}
      description={tx("Who can open the home screen without an account.")}
    >
      <SettingRow
        label={tx("Allow guest entry")}
        hint={tx(
          "When off, the home screen requires an account. Public links and published radar data stay read-only and public.",
        )}
        htmlFor="guest-entry-enabled"
      >
        <Switch
          id="guest-entry-enabled"
          checked={enabled}
          disabled={busy}
          onCheckedChange={(value) => {
            setEnabled(value);
            setMessage("");
          }}
        />
      </SettingRow>
      <SettingsActions>
        <span role="status" className="me-auto text-sm text-muted-foreground">
          {message}
        </span>
        <Button size="sm" onClick={save} disabled={busy || enabled === saved}>
          <Save />
          {busy ? tx("Saving…") : tx("Save")}
        </Button>
      </SettingsActions>
    </SettingsCard>
  );
}
