import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Clock,
  Code2,
  GitCompare,
  History,
  Inbox,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  Link2,
  List,
  Network,
  Plug,
  Radar,
  ScanSearch,
  Settings,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";

/** Display-only icon + one-line description for menu items, keyed by route. */
export interface NavMeta {
  icon: LucideIcon;
  description: string;
}

const META: Record<string, NavMeta> = {
  "/": { icon: Radar, description: "The live technology radar" },
  "/technologies": { icon: List, description: "Browse and filter every technology" },
  "/history": { icon: History, description: "How the radar looked in past periods" },
  "/compare": { icon: GitCompare, description: "Put technologies side by side" },
  "/inspector": { icon: ScanSearch, description: "Check a package file against the radar" },
  "/timeline": { icon: Clock, description: "Entries, exits and moves over time" },
  "/requests": { icon: Inbox, description: "Propose, follow and review changes" },
  "/trends": { icon: TrendingUp, description: "Patterns and movement across the radar" },
  "/ai-suggest": { icon: Sparkles, description: "AI ideas for new technologies" },
  "/dependencies": { icon: Network, description: "How technologies depend on each other" },
  "/reviews": { icon: Users, description: "Stewardship and team reviews" },
  "/notifications": { icon: Bell, description: "Updates on what you follow" },
  "/dashboard": { icon: LayoutDashboard, description: "Key numbers at a glance" },
  "/security": { icon: ShieldCheck, description: "Security audit trail" },
  "/cyber-review": { icon: ShieldCheck, description: "Clearances and yearly security re-checks" },
  "/monitoring": { icon: Activity, description: "Errors and service health" },
  "/dependency-monitoring": { icon: BarChart3, description: "Package vulnerability scans" },
  "/manage/committee": {
    icon: Landmark,
    description: "Governance committee: pipeline, meetings and decisions",
  },
  "/decisions": { icon: Landmark, description: "What the governance committee decided" },
  "/manage/integrations": { icon: Plug, description: "Connected services" },
  "/api-docs": { icon: Code2, description: "Read-only API reference" },
  "/manage/help": { icon: LifeBuoy, description: "How to use the radar" },
  "/manage": { icon: Settings, description: "Site settings and administration" },
};

const FALLBACK: NavMeta = { icon: BookOpen, description: "" };
const EXTERNAL: NavMeta = { icon: Link2, description: "Opens an external site" };

export function navMeta(to: string | undefined, external = false): NavMeta {
  if (external) return EXTERNAL;
  return (to && META[to]) || FALLBACK;
}

/** Initials for the account avatar: first letters of up to two name parts, else the email's first letter. */
export function initialsOf(
  name: string | null | undefined,
  email: string | null | undefined,
): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length)
    return parts
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("");
  const e = (email ?? "").trim();
  return e ? e[0]!.toUpperCase() : "";
}
