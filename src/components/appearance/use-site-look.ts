import { useI18n } from "@/lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useRadarStore } from "@/lib/radar-store";
import { ownedBrandFile, unsavedUpload } from "@/lib/brand-logo";
import { applySiteLook, siteLookFrom, validateSiteLook, type SiteLook } from "@/lib/site-look";
import {
  formatSettingsValue,
  settingsChanges,
  useUnsavedForm,
} from "@/components/manage/unsaved-context";
import { removeBrandFile, uploadLogo } from "./brand-storage";

export interface SiteLookApi {
  draft: SiteLook;
  saved: SiteLook;
  error: string;
  uploading: boolean;
  set: <K extends keyof SiteLook>(key: K, value: SiteLook[K]) => void;
  replace: (next: SiteLook) => void;
  upload: (file: File) => Promise<void>;
  removeLogo: () => void;
}

const reviewFields = {
  title: "Site name",
  titleAr: "Alternate site name",
  logo: "Logo",
  arabicEnabled: "Arabic language",
  footerPrefix: "Footer text",
  footerFirst: "First footer link label",
  footerSecond: "Second footer link label",
  footerFirstUrl: "First footer link",
  footerSecondUrl: "Second footer link",
  about: "About information",
  colorTheme: "Colour palette",
  designTheme: "Design theme",
  hiddenDesignThemes: "Hidden design themes",
  siteMode: "Display mode",
  settingsStyle: "Settings style",
  fontTheme: "Font",
  loginStyle: "Sign-in design",
  radarStyle: "Radar style",
  detailStyle: "Technology details style",
  techPageLayout: "Technology page layout",
  govcomLayout: "Committee page layout",
  requestsLayout: "Requests page layout",
  govcomParts: "Committee page sections",
  reportsViews: "Report views",
  indicators: "Radar indicators",
} satisfies Record<keyof SiteLook, string>;

/**
 * Admin draft of the whole site look. Registers with the Settings shell, whose
 * single Save writes it in one settings update.
 */
export function useSiteLook(): SiteLookApi {
  const { tx } = useI18n();
  const { settings, setSettings } = useRadarStore();
  const saved = useMemo(() => siteLookFrom(settings), [settings]);
  const savedKey = JSON.stringify(saved);
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const latest = useRef({ draft, saved, settings });
  latest.current = { draft, saved, settings };
  // A stored change (save, realtime) restarts the draft from what is stored.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setDraft(saved), [savedKey]);
  const dirty = JSON.stringify(draft) !== savedKey;

  const set = <K extends keyof SiteLook>(key: K, value: SiteLook[K]) => {
    setDraft((cur) => ({ ...cur, [key]: value }));
    setError("");
  };
  const save = async () => {
    const { draft: d, saved: s, settings: current } = latest.current;
    const msg = validateSiteLook(d);
    if (msg) {
      setError(msg);
      toast.error(msg);
      return false;
    }
    setBusy(true);
    try {
      const ok = await setSettings(applySiteLook(current, d));
      if (ok && s.logo !== d.logo) await removeBrandFile(ownedBrandFile(s.logo));
      if (!ok) toast.error(tx("Site look not saved — try again."));
      return ok;
    } finally {
      setBusy(false);
    }
  };
  const discard = () => {
    const { draft: d, saved: s } = latest.current;
    void removeBrandFile(unsavedUpload(d.logo, s.logo));
    setDraft(s);
    setError("");
  };
  useUnsavedForm("site-look", {
    dirty,
    busy: busy || uploading,
    save,
    discard,
    changes: settingsChanges(
      saved,
      draft,
      reviewFields,
      (key) => {
        const current = latest.current;
        if (key === "logo")
          void removeBrandFile(unsavedUpload(current.draft.logo, current.saved.logo));
        set(key, current.saved[key]);
      },
      (value, key) => {
        if (key === "logo") return value ? (value === saved.logo ? "Saved logo" : "New logo") : "";
        if (key === "footerFirstUrl" || key === "footerSecondUrl") {
          // Display the destination without query or fragment values.
          return String(value).split(/[?#]/, 1)[0] ?? "";
        }
        return formatSettingsValue(value);
      },
    ),
  });

  return {
    draft,
    saved,
    error,
    uploading,
    set,
    replace: (next) => {
      setDraft(next);
      setError("");
    },
    upload: async (file) => {
      setUploading(true);
      try {
        const path = await uploadLogo(file);
        // A replaced, never-saved upload is ours to clean up.
        void removeBrandFile(unsavedUpload(latest.current.draft.logo, latest.current.saved.logo));
        set("logo", path);
      } catch (err) {
        const msg = err instanceof Error ? err.message : tx("Upload failed.");
        setError(msg);
        toast.error(msg);
      } finally {
        setUploading(false);
      }
    },
    removeLogo: () => {
      // A just-uploaded, never-saved file is removed now; the saved one only after Save.
      void removeBrandFile(unsavedUpload(latest.current.draft.logo, latest.current.saved.logo));
      set("logo", "");
    },
  };
}
