import { Eye } from "lucide-react";

/** Shown while a page renders a `?layout=` preview; links back to the saved layout. */
export function LayoutPreviewBanner({
  previewName,
  savedName,
  closeTo,
}: {
  previewName: string;
  savedName: string;
  closeTo: React.ReactNode;
}) {
  return (
    <div
      role="status"
      className="mx-auto mt-3 flex w-full max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-primary/40 bg-primary/10 px-4 py-2 text-sm text-foreground"
    >
      <Eye className="size-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        Previewing the {previewName} layout in this tab. Everyone else sees {savedName}; nothing is
        saved.
      </span>
      {closeTo}
    </div>
  );
}
