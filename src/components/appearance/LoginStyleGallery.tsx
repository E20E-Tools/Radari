import { useI18n } from "@/lib/i18n";
import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LoginFrame } from "@/components/LoginFrame";
import { LOGIN_STYLES } from "@/lib/login-style";
import { useRadarStore } from "@/lib/radar-store";
import type { SiteLookApi } from "./use-site-look";

export function LoginStyleGallery({ site }: { site: SiteLookApi }) {
  const { tx, tl } = useI18n();
  const [dark, setDark] = useState(false);
  const { settings } = useRadarStore();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-muted-foreground">
          {tx("Only admins · Everyone sees this")}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-pressed={dark}
          onClick={() => setDark((value) => !value)}
          aria-label={tx("Night sign-in preview")}
        >
          {dark ? <Moon className="size-4" /> : <Sun className="size-4" />}{" "}
          {dark ? tx("Night") : tx("Light")}
        </Button>
      </div>
      <div
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
        role="group"
        aria-label={tx("Sign-in screen designs")}
      >
        {LOGIN_STYLES.map(({ id, name }) => (
          <Button
            key={id}
            type="button"
            variant="outline"
            className="login-preview-choice h-auto flex-col items-stretch gap-2 p-2"
            aria-label={tx("Use {name} sign-in design", { name: tl(name) })}
            aria-pressed={site.draft.loginStyle === id}
            onClick={() => site.set("loginStyle", id)}
          >
            <div
              className={`login-thumbnail ${dark ? "dark" : "login-preview-light"}`}
              aria-hidden="true"
              inert
            >
              <div className="login-thumbnail-stage">
                <LoginFrame
                  style={id}
                  preview
                  previewSettings={{
                    ...settings,
                    title: site.draft.title,
                    logo: site.draft.logo,
                  }}
                >
                  <div className="text-center">
                    <h2 className="text-2xl font-semibold">{tx("Sign in")}</h2>
                    <div className="mt-4 grid gap-3">
                      <div className="rounded-md border border-border bg-background p-3 text-start text-foreground">
                        {tx("Email")}
                      </div>
                      <div className="rounded-md border border-border bg-background p-3 text-start text-foreground">
                        {tx("Password")}
                      </div>
                      <div className="rounded-md bg-primary p-3 text-primary-foreground">
                        {tx("Sign in")}
                      </div>
                    </div>
                  </div>
                </LoginFrame>
              </div>
            </div>
            <span className="text-sm font-medium">{tl(name)}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}
