import type React from "react";

/** Picker hover/focus preview handlers: mouse hover or keyboard focus shows the theme; leaving reverts. */
export function previewHandlers(onPreview?: (on: boolean) => void) {
  if (!onPreview) return {};
  return {
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === "mouse" && onPreview(true),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === "mouse" && onPreview(false),
    onFocus: (e: React.FocusEvent<HTMLElement>) =>
      e.currentTarget.matches(":focus-visible") && onPreview(true),
    onBlur: () => onPreview(false),
  };
}
