import { useI18n } from "@/lib/i18n";
import { Link } from "@tanstack/react-router";
import { CalendarClock, LayoutDashboard, Table2 } from "lucide-react";

/** Navigation within the team workspace. */
export function TeamWorkTabs() {
  const { tl, tx } = useI18n();
  const tabs = [
    { to: "/dashboard", label: tx("Dashboard"), icon: LayoutDashboard },
    { to: "/dashboard/technologies", label: tx("Workbench"), icon: Table2 },
    { to: "/reviews", label: tx("Reviews"), icon: CalendarClock },
  ] as const;
  return (
    <nav
      aria-label={tx("Team workspace")}
      className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-muted/40 p-0.5 text-[13px]"
    >
      {tabs.map((t) => (
        <Link
          key={t.to}
          to={t.to}
          activeOptions={{ exact: true }}
          className="radar-nav-control inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1"
        >
          <t.icon className="size-3.5 shrink-0" aria-hidden />
          {tl(t.label)}
        </Link>
      ))}
    </nav>
  );
}
