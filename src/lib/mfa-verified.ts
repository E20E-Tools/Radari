import { createContext } from "react";

/**
 * Set by a page-level MfaGate once the admin has verified, so nested sections do not prompt
 * again. Only a completed verification (assurance level 2) may set it.
 */
export const MfaVerifiedContext = createContext(false);
