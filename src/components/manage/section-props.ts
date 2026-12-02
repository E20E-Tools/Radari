/** Props every lazily loaded Settings section receives from the shell. */
export interface SectionProps {
  /** Active sub-tab id (already validated against the section's tabs). */
  tab?: string | undefined;
  onTab: (tab: string) => void;
  /** The section's tabs this person can open (registry order), for sections made of tabs. */
  tabs?: { id: string; title: string }[] | undefined;
  /** Extra URL parameters: `ind` (indicator filter) and `add` (prefilled new technology name). */
  params: { ind?: string | undefined; add?: string | undefined };
}
