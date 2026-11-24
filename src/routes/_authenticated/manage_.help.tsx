import { useI18n } from "@/lib/i18n";
import { PageHeading } from "@/components/PageHeading";
import { AdminMfaRequired } from "@/components/AdminMfaRequired";
import { createFileRoute, Link } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/manage_/help")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Admin guide — Tech Radar" },
      {
        name: "description",
        content:
          "How admins manage users, guest access, technologies, requests, designs and AI settings.",
      },
      { property: "og:title", content: "Admin guide — Tech Radar" },
      {
        property: "og:description",
        content:
          "How admins manage users, guest access, technologies, requests, designs and AI settings.",
      },
      { property: "og:type", content: "article" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => (
    <AdminMfaRequired>
      <HelpPage />
    </AdminMfaRequired>
  ),
});

type Section = { title: string; steps: string[] };

const EN: Section[] = [
  {
    title: "Finding things in Settings",
    steps: [
      "Settings is grouped: Overview, Content, Appearance, People & access, Governance, AI, Integrations, System and Personal. Use the search box (press /) to filter by name or keyword.",
      "Overview shows ring counts, items needing attention and a security checklist with links to fix each item.",
    ],
  },
  {
    title: "How saving works",
    steps: [
      "Appearance and Navigation menu share the Save/Discard bar at the bottom of the page.",
      "Sign-in & security, Features, AI provider and budget, Radar structure and integration cards have their own Save button; security-weakening changes still need a reason and independent review.",
      "If you leave a section, switch tab or reload with unsaved edits, you are asked first. Another card saving never erases your unsaved draft.",
      "On the Appearance page, parts marked \u201cOnly you\u201d are saved in this browser for you; parts marked \u201cEveryone\u201d (admins) are saved for every visitor. One Save covers both.",
    ],
  },
  {
    title: "Turning services on and off",
    steps: [
      "Open Settings → System → Features. Stage individual or group changes and choose the audience.",
      "Review & save shows the changes and dependent services. Enter a reason of at least five characters; Discard applies nothing.",
      "Disabled services keep their data and refuse service operations. Core services stay available. History shows who changed each switch and why.",
    ],
  },
  {
    title: "Users, roles and guest access",
    steps: [
      "Open People & access → Users & roles to add staff, change roles, suspend or restore accounts. Roles: Admin (full), Editor (edit technologies), Viewer (read only).",
      "The Guest access switch at the top of Users & roles controls whether visitors see the entry screen without signing in. The public radar itself stays readable.",
      "You cannot suspend or delete your own account, and the last active admin cannot be removed. Admin accounts must be changed to another role before they can be deleted.",
      "Set password signs the person out everywhere and leaves a notice in the app. Every change is recorded.",
      "Edit groups on a person's row chooses the groups they belong to.",
      "Cybersecurity approval is a separate permission granted per person from Users & roles.",
    ],
  },
  {
    title: "Groups and the permission matrix",
    steps: [
      "Open People & access → Groups & permissions. Groups collects people who need the same access. One group exists for each radar section and follows its name; these cannot be deleted. Create your own groups, rename them and choose members.",
      "Permission matrix: choose a group or a person, then set each section to From role, No access, View or Edit. Add a technology exception to change access for one technology only.",
      "Services lists each page and tool (history, trends, reports, AI and so on) with From role, No access, Read, Write or Admin. No access also hides the page from that person's menu.",
      "From role keeps what the role gives today. Admins always have full access. A direct grant to a person wins over their groups, and No access wins over other grants.",
      "These settings can only take access away: the server enforces No access and technology exceptions, while Read, Write or Admin never give a person more than their role already allows. To give someone more, change their role.",
      "Pick an optional expiry date before changing a cell; the grant stops on that day. Every change saves at once.",
      "Change log lists every change to groups, members and access, with a CSV export. It cannot be edited.",
    ],
  },
  {
    title: "Radar name, logo and footer",
    steps: [
      "Open Appearance → Logo, name & footer, type the name and choose a PNG, JPEG or WebP logo (up to 10 MB; it is resized).",
      "The footer credit line (\u201cBuild with\u201d and its two links) is edited in the same area. Links must start with https.",
      "Press Save in the bar at the bottom; the change then shows for everyone.",
    ],
  },
  {
    title: "Radar and details designs",
    steps: [
      "Appearance → Radar and Technology details panel set the default radar style (Pulse, Neon HUD, Glass Orbit, Neural Constellation, Blueprint) and panel layout (Classic Card, Side Drawer, Mission Control, Glass Spotlight, Bento Grid) for everyone.",
      "On the same page each person picks their own theme, light/dark, radar style, panel layout and motion (\u201cOnly you\u201d). The account menu\u2019s Appearance item opens this page; guests get a small Appearance window. Designs are visual only.",
    ],
  },
  {
    title: "Navigation menu",
    steps: [
      "Appearance → Navigation menu lets you rename, reorder, group, hide or add links, and choose which roles see each one. External links must use https.",
      "Settings always stays visible to admins.",
    ],
  },
  {
    title: "Sections (quadrants)",
    steps: [
      "Open Content → Radar structure to rename sections, change colours or add one (up to 8), then press Save.",
      "A section can only be removed when it has no technologies — move them first.",
      "Changing the number of sections resets manually dragged positions after the save is confirmed.",
    ],
  },
  {
    title: "Add or edit a technology",
    steps: [
      "Open Content → Technologies and click \u201cAdd technology\u201d, or the pencil next to an existing one. The same form opens from the technology page.",
      "Licence must be Commercial or Opensource. Cybersecurity approval can only be set by a person with that permission. Review dates are limited to six months ahead.",
      "The form stays open until the save is confirmed. If someone else changed the technology meanwhile, your draft is kept and you can reload or overwrite deliberately.",
      "Ring or section moves need a reason.",
    ],
  },
  {
    title: "Positions on the radar",
    steps: [
      "Open Content → Technologies → Position on radar and drag a technology dot; the ring and section follow where it lands.",
      "\u201cAuto-arrange\u201d resets dragged positions one by one and reports how many succeeded.",
    ],
  },
  {
    title: "Requests",
    steps: [
      "Everyone signed in uses the Requests page: My requests, New request (a four-step form) and, for admins, the Review queue.",
      "Admins approve, reject or ask for more information from the Review queue. Approving or rejecting needs a reason, and every decision is kept in the request history.",
      "Unsent request drafts are kept in the browser for each account and are cleared on sign-out.",
    ],
  },
  {
    title: "Analyze pages",
    steps: [
      "The Analyze menu holds AI Suggest, Trends, History, Over time, Compare, Inspector and Dependencies.",
      "History and Over time choose a period from the dropdown. AI Suggest drafts only become changes after an admin accepts them.",
    ],
  },
  {
    title: "AI settings",
    steps: [
      "Open AI → Provider and budget to choose the provider and model and set the monthly spend limit.",
      "While a spend limit is on, every model used needs a price per million input and output tokens, or AI features refuse to run.",
      "AI never changes the radar on its own; its suggestions wait for a person.",
    ],
  },
  {
    title: "Help booklet",
    steps: [
      "The full user guide is available as a PDF from the Help menu in the top bar (\u201cHelp booklet (PDF)\u201d).",
    ],
  },
];

function HelpPage() {
  const { tl, tx } = useI18n();
  const dirArrowBack = "←";
  const sections = EN;
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <Link to="/manage" className="text-sm text-primary hover:underline">
        <span aria-hidden="true">{dirArrowBack}</span> {tx("Back to Settings")}
      </Link>
      <PageHeading className="mt-3">{tx("Radar admin guide")}</PageHeading>
      <div className="mt-8 space-y-6">
        {sections.map((s) => (
          <section key={s.title} className="rounded-xl border border-border bg-card shadow-sm p-5">
            <h2 className="font-display text-lg font-semibold text-foreground">{tl(s.title)}</h2>
            <ul className="mt-3 list-disc space-y-2 ps-5 text-sm text-muted-foreground">
              {s.steps.map((x) => (
                <li key={x}>{tl(x)}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
