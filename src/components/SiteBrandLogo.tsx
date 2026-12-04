import { useTheme } from "@/lib/theme";
import tayfiLight from "@/assets/brand/Tayfi.svg";
import tayfiDark from "@/assets/brand/Tayfi-on-dark.svg";
import tayfiIcon from "@/assets/brand/Tayfi-icon.svg";

/** The application title is rendered next to this mark and remains independently editable. */
export function SiteBrandLogo({
  src,
  alt = "",
  className,
  compactOnSmall = false,
}: {
  src?: string;
  alt?: string;
  className: string;
  compactOnSmall?: boolean;
}) {
  const { theme } = useTheme();
  if (src && !src.split(/[?#]/, 1)[0]?.endsWith("/brand/logo-mwpcwolx-8ae438.png"))
    return <img src={src} alt={alt} className={className} />;
  return (
    <picture className="contents">
      {compactOnSmall && <source media="(max-width: 399px)" srcSet={tayfiIcon} />}
      <img src={theme === "dark" ? tayfiDark : tayfiLight} alt="" className={className} />
    </picture>
  );
}
