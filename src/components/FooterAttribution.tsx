import { Heart } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useRadarStore } from "@/lib/radar-store";
import { FOOTER_DEFAULTS, resolveFooterUrl } from "@/lib/footer-links";

const linkClass = "hover:text-foreground hover:underline focus-visible:outline-ring";

function Credit({ label, url }: { label: string; url: string | null }) {
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className={linkClass}>
      {label}
    </a>
  ) : (
    <span>{label}</span>
  );
}

export function FooterAttribution({ className = "" }: { className?: string }) {
  const { tx, tl } = useI18n();
  const { settings } = useRadarStore();
  return (
    <footer
      dir="ltr"
      className={
        "flex flex-wrap items-center justify-center gap-1.5 border-t border-border pt-5 text-center text-sm text-muted-foreground " +
        className
      }
    >
      <span>{tl(settings.footerPrefix || FOOTER_DEFAULTS.prefix)}</span>
      <Heart className="size-4 fill-destructive text-destructive" aria-label={tx("love")} />
      <span className="max-w-full break-words">
        <Credit
          label={settings.footerFirst ?? FOOTER_DEFAULTS.first}
          url={resolveFooterUrl(settings.footerFirstUrl, FOOTER_DEFAULTS.firstUrl)}
        />{" "}
        &amp;{" "}
        <Credit
          label={settings.footerSecond ?? FOOTER_DEFAULTS.second}
          url={resolveFooterUrl(settings.footerSecondUrl, FOOTER_DEFAULTS.secondUrl)}
        />
      </span>
    </footer>
  );
}
