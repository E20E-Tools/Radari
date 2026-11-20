import { useContext, useEffect, useState, type ReactNode } from "react";
import { useAuth } from "@/lib/auth";
import { useRadarStore } from "@/lib/radar-store";
import { MfaGate } from "@/components/MfaGate";
import { MfaVerifiedContext } from "@/lib/mfa-verified";
import { LoginFrame } from "@/components/LoginFrame";

export const RECOVERY_MFA_KEY = "radar-recovery-mfa";

/** Shows the two-step sign-in screen to admins before any admin page when the policy is on. */
export function AdminMfaRequired({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  const { settings } = useRadarStore();
  const verifiedAbove = useContext(MfaVerifiedContext);
  const [ok, setOk] = useState(false);
  const [recovery, setRecovery] = useState(false);
  useEffect(() => setRecovery(!!sessionStorage.getItem(RECOVERY_MFA_KEY)), []);
  if (verifiedAbove) return <>{children}</>;
  if ((recovery || (isAdmin && settings.requireAdminMfa)) && !ok)
    return (
      <LoginFrame>
        <MfaGate
          onPassed={() => {
            sessionStorage.removeItem(RECOVERY_MFA_KEY);
            setOk(true);
          }}
        />
      </LoginFrame>
    );
  return <>{children}</>;
}
