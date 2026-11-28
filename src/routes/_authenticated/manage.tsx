import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { MfaGate } from "@/components/MfaGate";
import { LoginFrame } from "@/components/LoginFrame";
import { RECOVERY_MFA_KEY } from "@/components/AdminMfaRequired";
import { ManageShell } from "@/components/manage/ManageShell";
import { MfaVerifiedContext } from "@/lib/mfa-verified";
import { useAuth } from "@/lib/auth";
import { useRadarStore } from "@/lib/radar-store";

type ManageSearch = { section?: string; tab?: string; ind?: string; add?: string; rview?: string };
const str = (v: unknown) => (typeof v === "string" && v.length <= 60 ? v : undefined);

export const Route = createFileRoute("/_authenticated/manage")({
  staticData: { sitemap: false },
  validateSearch: (s: Record<string, unknown>): ManageSearch => {
    const out: ManageSearch = {};
    const section = str(s["section"]);
    const tab = str(s["tab"]);
    const ind = str(s["ind"]);
    if (section) out.section = section;
    if (tab) out.tab = tab;
    if (ind) out.ind = ind;
    // Prefilled name for "Add technology" from the unmet-search report (text only, capped).
    const add = typeof s["add"] === "string" ? s["add"].trim().slice(0, 120) : "";
    if (add) out.add = add;
    // Report view preview from Settings › Appearance (`?rview=daily:heatmap`); validated again when read.
    const view =
      typeof s["rview"] === "string" && /^[a-zA-Z]{2,20}:[a-z]{2,20}$/.test(s["rview"])
        ? s["rview"]
        : "";
    if (view) out.rview = view;
    return out;
  },
  head: () => ({
    meta: [
      { title: "Settings — Tech Radar" },
      {
        name: "description",
        content: "Manage technologies, appearance, people, AI, integrations and your preferences.",
      },
      { property: "og:title", content: "Settings — Tech Radar" },
      {
        property: "og:description",
        content: "One place for radar content, appearance, access and system settings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ManagePage,
});

function ManagePage() {
  const search = Route.useSearch();
  const { isAdmin } = useAuth();
  const { settings } = useRadarStore();
  const [mfaOk, setMfaOk] = useState(false);

  if (isAdmin && settings.requireAdminMfa && !mfaOk)
    return (
      <LoginFrame>
        <MfaGate
          onPassed={() => {
            sessionStorage.removeItem(RECOVERY_MFA_KEY);
            setMfaOk(true);
          }}
        />
      </LoginFrame>
    );
  return (
    <MfaVerifiedContext.Provider value={mfaOk}>
      <ManageShell
        sectionRaw={search.section}
        tabRaw={search.tab}
        ind={search.ind}
        add={search.add}
      />
    </MfaVerifiedContext.Provider>
  );
}
