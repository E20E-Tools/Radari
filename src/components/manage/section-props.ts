/** Props every lazily loaded Settings section receives from the shell. */
export interface SectionProps {
  /** Active sub-tab id (already validated against the section's tabs). */
  tab?: string | undefined;
  onTab: (tab: string) => void;
  /** Extra URL parameters: `ind` (indicator filter) and `add` (prefilled new technology name). */
  params: { ind?: string | undefined; add?: string | undefined };
}
