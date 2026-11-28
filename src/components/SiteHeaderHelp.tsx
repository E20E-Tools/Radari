import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  Code2,
  Info,
  LifeBuoy,
  MessageCircleQuestion,
  Play,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";

type ItemProps = {
  icon: typeof Play;
  children: string;
  /** Short marker after the label (for example "New"). */
  badge?: string | undefined;
  onSelect?: () => void;
  href?: string;
  to?: string;
  inMenu: boolean;
  closeMobile: () => void;
};

/** One Help entry: a menu item in the header Help menu, a plain link/button in the mobile sheet. */
function Item({ icon: Icon, children, badge, onSelect, href, to, inMenu, closeMobile }: ItemProps) {
  const body = (
    <>
      <Icon className="size-4" aria-hidden />
      {children}
      {badge && (
        <span className="ms-auto rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
          {badge}
        </span>
      )}
    </>
  );
  const cls = "flex min-h-11 w-full items-center gap-2 rounded-md px-2 text-sm lg:min-h-9";
  const el = to ? (
    <Link to={to as "/"} className={cls} onClick={() => closeMobile()}>
      {body}
    </Link>
  ) : href ? (
    <a href={href} download="e20e-tech-radar-help-booklet.pdf" className={cls}>
      {body}
    </a>
  ) : (
    <Button
      type="button"
      variant="ghost"
      className={`${cls} justify-start font-normal`}
      onClick={onSelect}
    >
      {body}
    </Button>
  );
  return inMenu ? (
    <DropdownMenuItem asChild={!!(to || href)} onSelect={onSelect}>
      {to || href ? el : body}
    </DropdownMenuItem>
  ) : (
    el
  );
}

export function HeaderHelpItems({
  inMenu,
  closeMobile,
  onAbout,
  onWhatsNew,
  whatsNewUnseen,
  tour,
  onTour,
  video,
  onVideo,
  booklet,
  apiDocs,
  helpPage,
}: {
  inMenu: boolean;
  closeMobile: () => void;
  onAbout: () => void;
  onWhatsNew: () => void;
  /** The newest entry has not been opened in this browser. */
  whatsNewUnseen: boolean;
  tour: boolean;
  onTour: () => void;
  video: boolean;
  onVideo: () => void;
  booklet: boolean;
  apiDocs: boolean;
  helpPage: boolean;
}) {
  const { tx } = useI18n();
  const shared = { inMenu, closeMobile };
  return (
    <>
      <Item {...shared} icon={Info} onSelect={onAbout}>
        {tx("About")}
      </Item>
      <Item
        {...shared}
        icon={Sparkles}
        onSelect={onWhatsNew}
        badge={whatsNewUnseen ? tx("New") : undefined}
      >
        {tx("What's new")}
      </Item>
      {tour && (
        <Item {...shared} icon={Play} onSelect={onTour}>
          {tx("Take the tour")}
        </Item>
      )}
      {video && (
        <Item {...shared} icon={Play} onSelect={onVideo}>
          {tx("Intro video")}
        </Item>
      )}
      {booklet && (
        <Item {...shared} icon={BookOpen} href="/downloads/e20e-tech-radar-help-booklet.pdf">
          {tx("Help booklet (PDF)")}
        </Item>
      )}
      {apiDocs && (
        <Item {...shared} icon={Code2} to="/api-docs">
          {tx("API docs")}
        </Item>
      )}
      <Item {...shared} icon={MessageCircleQuestion} to="/help">
        {tx("Questions & answers")}
      </Item>
      {helpPage && (
        <Item {...shared} icon={LifeBuoy} to="/manage/help">
          {tx("Admin guide")}
        </Item>
      )}
    </>
  );
}
