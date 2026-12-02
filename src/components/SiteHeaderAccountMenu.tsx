import { Link } from "@tanstack/react-router";
import { LogIn, LogOut, Palette, Settings, SlidersHorizontal, UserRound } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";
import type { useAuth } from "@/lib/auth";

type Auth = ReturnType<typeof useAuth>;

/** Account avatar menu; markup unchanged from SiteHeader. */
export function HeaderAccountMenu({
  user,
  userName,
  initials,
  isAdmin,
  notifications,
  manageEntry,
  signOut,
}: {
  user: Auth["user"];
  userName: string;
  initials: string;
  isAdmin: boolean;
  notifications: boolean;
  manageEntry: { to: string; label: string } | null;
  signOut: Auth["signOut"];
}) {
  const { tx } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={tx("Account and preferences")}
          className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-primary/10 text-xs font-semibold text-primary-ink transition-colors hover:border-primary focus-visible:outline-2"
        >
          {user && initials ? initials : <UserRound className="size-4" aria-hidden />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="break-words">
          {user ? (
            <>
              {userName && <span className="block text-sm">{userName}</span>}
              <span className="block text-xs font-normal text-muted-foreground">{user.email}</span>
            </>
          ) : (
            tx("Guest")
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {isAdmin && (
          <DropdownMenuItem asChild>
            <Link to="/manage" search={{ section: "site-look", tab: "look" }}>
              <Palette /> {tx("Appearance")}
            </Link>
          </DropdownMenuItem>
        )}
        {notifications && (
          <DropdownMenuItem asChild>
            <Link to="/manage" search={{ section: "preferences" }}>
              <SlidersHorizontal />
              {tx("Notifications")}
            </Link>
          </DropdownMenuItem>
        )}
        {manageEntry && (
          <DropdownMenuItem asChild>
            <Link to={manageEntry.to}>
              <Settings />
              {manageEntry.label}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        {user ? (
          <DropdownMenuItem
            className="text-destructive focus:text-destructive"
            onSelect={() => void signOut()}
          >
            <LogOut />
            {tx("Sign out")}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem asChild>
            <Link to="/auth">
              <LogIn />
              {tx("Sign in")}
            </Link>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
