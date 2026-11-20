import { Redo2, Undo2, Upload, Download, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/lib/i18n";
import { EDITABLE_HOME_SCREENS, type HomeScreenId } from "@/lib/home-layout";
import { SettingsToolbar } from "./settings-ui";

type Device = "desktop" | "tablet" | "mobile";

/** Builder tools row (screen, device, theme, direction, history, zoom, import/export); markup unchanged. */
export function HomeBuilderToolbar({
  screen,
  onScreenChange,
  device,
  onDeviceChange,
  dark,
  onToggleDark,
  canUndo,
  onUndo,
  canRedo,
  onRedo,
  zoom,
  onZoom,
  visitor,
  onToggleVisitor,
  showCompare,
  originalView,
  onToggleCompare,
  onHistory,
  onExport,
  onImport,
}: {
  screen: HomeScreenId;
  onScreenChange: (screen: HomeScreenId) => void;
  device: Device;
  onDeviceChange: (device: Device) => void;
  dark: boolean;
  onToggleDark: () => void;
  canUndo: boolean;
  onUndo: () => void;
  canRedo: boolean;
  onRedo: () => void;
  zoom: number;
  onZoom: (zoom: number) => void;
  visitor: boolean;
  onToggleVisitor: () => void;
  showCompare: boolean;
  originalView: boolean;
  onToggleCompare: () => void;
  onHistory: () => void;
  onExport: () => void;
  onImport: (file: File | undefined) => Promise<void>;
}) {
  const { tx } = useI18n();
  return (
    <SettingsToolbar label={tx("Builder tools")}>
      <Tabs value={screen} onValueChange={(v) => onScreenChange(v as HomeScreenId)}>
        <TabsList>
          {EDITABLE_HOME_SCREENS.map((s) => (
            <TabsTrigger key={s} value={s}>
              {s === "entry" ? tx("Entry") : tx("Radar")}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <select
        aria-label={tx("Device preview")}
        className="h-9 rounded-md border border-border bg-background text-sm"
        value={device}
        onChange={(e) => onDeviceChange(e.target.value as Device)}
      >
        <option value="desktop">{tx("Desktop")}</option>
        <option value="tablet">{tx("Tablet")}</option>
        <option value="mobile">{tx("Mobile")}</option>
      </select>
      <Button variant="outline" aria-pressed={dark} onClick={onToggleDark}>
        {dark ? tx("Dark") : tx("Light")}
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title={tx("Undo")}
        aria-label={tx("Undo")}
        disabled={!canUndo}
        onClick={onUndo}
      >
        <Undo2 className="size-4" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title={tx("Redo")}
        aria-label={tx("Redo")}
        disabled={!canRedo}
        onClick={onRedo}
      >
        <Redo2 className="size-4" />
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title={tx("Zoom out")}
        aria-label={tx("Zoom out")}
        onClick={() => onZoom(Math.max(25, zoom - 10))}
      >
        <ZoomOut className="size-4" />
      </Button>
      <span className="w-10 text-xs">{zoom}%</span>
      <Button
        size="icon"
        variant="ghost"
        title={tx("Zoom in")}
        aria-label={tx("Zoom in")}
        onClick={() => onZoom(Math.min(100, zoom + 10))}
      >
        <ZoomIn className="size-4" />
      </Button>
      <Button variant="outline" aria-pressed={visitor} onClick={onToggleVisitor}>
        {tx("Visitor view")}
      </Button>
      {showCompare && (
        <Button variant="outline" aria-pressed={originalView} onClick={onToggleCompare}>
          {tx("Compare original")}
        </Button>
      )}
      <Button variant="outline" onClick={onHistory}>
        {tx("History")}
      </Button>
      <Button
        size="icon"
        variant="ghost"
        title={tx("Export JSON")}
        aria-label={tx("Export JSON")}
        onClick={onExport}
      >
        <Download className="size-4" />
      </Button>
      <label className="inline-flex min-h-9 cursor-pointer items-center gap-1 text-xs">
        <Upload className="size-4" />
        {tx("Import")}
        <input
          aria-label={tx("Import layout JSON")}
          type="file"
          accept="application/json,.json"
          className="w-24 text-xs"
          onChange={(e) => void onImport(e.target.files?.[0])}
        />
      </label>
    </SettingsToolbar>
  );
}
