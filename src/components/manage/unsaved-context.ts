import { createContext, useContext, useEffect, useRef } from "react";

/** A form that tracks unsaved edits; the Settings shell shows one Save/Discard bar for it. */
export interface UnsavedForm {
  label?: string;
  dirty: boolean;
  busy?: boolean;
  /** Resolves true when everything saved. */
  save: () => Promise<boolean>;
  discard: () => void;
  /**
   * The form keeps its own save path (reason, approval or review-before-commit). The shell
   * protects it from silent loss on navigation but its shared Save bar never saves it.
   */
  guardOnly?: boolean;
}

export interface UnsavedRegistry {
  register: (id: string, form: UnsavedForm | null) => void;
}

export const UnsavedContext = createContext<UnsavedRegistry | null>(null);

/**
 * Registers a form with the nearest Settings shell. Returns true when the shell
 * owns Save/Discard (so the form hides its own buttons); false when used alone.
 */
export function useUnsavedForm(id: string, form: UnsavedForm): boolean {
  const reg = useContext(UnsavedContext);
  const latest = useRef(form);
  latest.current = form;
  useEffect(() => {
    if (!reg) return;
    reg.register(id, {
      dirty: form.dirty,
      label: form.label ?? id,
      busy: form.busy ?? false,
      guardOnly: form.guardOnly ?? false,
      save: () => latest.current.save(),
      discard: () => latest.current.discard(),
    });
  }, [reg, id, form.label, form.dirty, form.busy, form.guardOnly]);
  useEffect(() => {
    if (!reg) return;
    return () => reg.register(id, null);
  }, [reg, id]);
  return !!reg;
}

/** Leave protection for a form with its own protected save path (see `guardOnly`). */
export function useDraftGuard(id: string, dirty: boolean, discard: () => void): void {
  useUnsavedForm(id, { dirty, guardOnly: true, save: async () => false, discard });
}

/** Navigation stays safe only when it keeps the same section AND tab mounted. */
export function keepsFormsMounted(
  current: { pathname: string; search: unknown },
  next: { pathname: string; search: unknown },
): boolean {
  const c = (current.search ?? {}) as { section?: string; tab?: string };
  const n = (next.search ?? {}) as { section?: string; tab?: string };
  return next.pathname === current.pathname && n.section === c.section && n.tab === c.tab;
}

/** What the shell's Save/Discard controls show for the forms registered in the current section. */
export function saveControlsState(forms: Iterable<UnsavedForm>): {
  /** A savable (non-guard-only) form is on screen. */
  show: boolean;
  /** Something savable differs from what is stored; buttons enabled. */
  dirty: boolean;
  busy: boolean;
} {
  const all = [...forms];
  const savable = all.filter((f) => !f.guardOnly);
  return {
    show: savable.length > 0,
    dirty: savable.some((f) => f.dirty),
    busy: all.some((f) => f.dirty && f.busy),
  };
}
