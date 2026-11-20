import { createContext, useContext } from "react";
import type { User } from "@supabase/supabase-js";

interface AuthValue {
  user: User | null;
  isAdmin: boolean;
  canEdit: boolean;
  hasRole: boolean;
  refreshRole: () => void;
  loading: boolean;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthValue | null>(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
