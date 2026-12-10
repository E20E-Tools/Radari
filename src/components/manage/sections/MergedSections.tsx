import { lazy, Suspense, type ComponentType } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useI18n } from "@/lib/i18n";
import type { SectionProps } from "../section-props";

/**
 * Sections made of tabs (Settings rebuild, 1 Dec 2026). The registry decides which tabs a person
 * sees; each tab still renders the original component with its own role, MFA and feature gates,
 * and only the open tab's code loads.
 */
type Panels = Record<string, ComponentType<SectionProps>>;

const named = <K extends string>(
  load: () => Promise<Record<K, ComponentType<SectionProps>>>,
  key: K,
) => lazy(() => load().then((m) => ({ default: m[key] })));

function TabbedSection({
  label,
  panels,
  ...props
}: SectionProps & { label: string; panels: Panels }) {
  const { tx, tl } = useI18n();
  const tabs = (props.tabs ?? []).filter((t) => panels[t.id]);
  const active = tabs.find((t) => t.id === props.tab) ?? tabs[0];
  const Panel = active ? panels[active.id] : undefined;
  if (!active || !Panel) return null;
  const many = tabs.length > 1;
  return (
    <div className="space-y-5">
      {many && (
        <Tabs value={active.id} onValueChange={props.onTab}>
          <TabsList
            aria-label={tx(label)}
            className="h-auto max-w-full flex-wrap justify-start gap-1 print:hidden"
          >
            {tabs.map((t) => (
              <TabsTrigger
                key={t.id}
                value={t.id}
                id={`settings-tab-${t.id}`}
                // The one panel below holds every tab; Radix would point at TabsContent we do not render.
                aria-controls="settings-tabpanel"
                className="min-h-10 flex-none"
              >
                {tl(t.title)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}
      <div
        id="settings-tabpanel"
        role={many ? "tabpanel" : undefined}
        aria-labelledby={many ? `settings-tab-${active.id}` : undefined}
      >
        <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}>
          <Panel key={active.id} {...props} tab={undefined} />
        </Suspense>
      </div>
    </div>
  );
}

const appearance = () => import("./AppearanceSections");
const people = () => import("./PeopleSections");
const governance = () => import("./GovernanceSections");
const system = () => import("./SystemSections");
const activity = () => import("./ActivityPanels");

const SITE_LOOK: Panels = {
  identity: named(appearance, "BrandingSection"),
  look: named(appearance, "AppearanceSection"),
  home: lazy(() => import("./HomePageSection")),
  menu: named(appearance, "NavigationSection"),
};
export function SiteLookSection(props: SectionProps) {
  return <TabbedSection {...props} label="Site look" panels={SITE_LOOK} />;
}

const USERS: Panels = {
  accounts: named(people, "UsersSection"),
  teams: named(people, "TeamsSection"),
  groups: named(people, "PermissionGroupsSection"),
  matrix: named(people, "PermissionMatrixSection"),
  rules: named(people, "AccessRulesSection"),
};
export function PeopleAccessSection(props: SectionProps) {
  return <TabbedSection {...props} label="Users, teams & permissions" panels={USERS} />;
}

const GOVERNANCE: Panels = {
  requests: named(governance, "RequestsReviewSection"),
  committee: named(governance, "CommitteeSection"),
  compliance: named(governance, "GovernanceSection"),
};
export function GovernanceWorkflowSection(props: SectionProps) {
  return <TabbedSection {...props} label="Requests & committee" panels={GOVERNANCE} />;
}

const AI: Panels = {
  provider: lazy(() => import("./AiSection")),
  tools: lazy(() =>
    import("./AiToolsSection").then((m) => ({
      default: m.default as ComponentType<SectionProps>,
    })),
  ),
};
export function AiTabsSection(props: SectionProps) {
  return <TabbedSection {...props} label="AI" panels={AI} />;
}

const NOTIFY: Panels = {
  email: lazy(() =>
    import("./EmailSection").then((m) => ({
      default: m.default as ComponentType<SectionProps>,
    })),
  ),
  channels: named(() => import("./IntegrationsSection"), "NotificationChannelsSection"),
};
export function NotificationsEmailSection(props: SectionProps) {
  return <TabbedSection {...props} label="Notifications & email" panels={NOTIFY} />;
}

const HEALTH: Panels = {
  status: lazy(() =>
    import("./SystemStatusSection").then((m) => ({
      default: m.default as ComponentType<SectionProps>,
    })),
  ),
  monitoring: named(system, "MonitoringSection"),
  features: named(system, "FeaturesSection"),
  architecture: lazy(() =>
    import("./ArchitectureSection").then((m) => ({
      default: m.default as ComponentType<SectionProps>,
    })),
  ),
  "code-map": lazy(() =>
    import("./CodeMapSection").then((m) => ({
      default: m.default as ComponentType<SectionProps>,
    })),
  ),
};
export function HealthSection(props: SectionProps) {
  return <TabbedSection {...props} label="System health" panels={HEALTH} />;
}

const ACTIVITY: Panels = {
  log: lazy(() =>
    import("@/components/ActivitySection").then((m) => ({
      default: m.ActivitySection as ComponentType<SectionProps>,
    })),
  ),
  reports: named(system, "ReportsActivitySection"),
  permissions: named(activity, "PermissionChangesPanel"),
  searches: named(activity, "UnmetSearchesPanel"),
  feedback: named(activity, "PageFeedbackPanel"),
};
export function ActivityReportsSection(props: SectionProps) {
  return <TabbedSection {...props} label="Activity & reports" panels={ACTIVITY} />;
}
