import { toast } from "sonner";

/** Copies the full-page link for a technology and reports the outcome. */
export async function copyTechLink(id: string) {
  const url = `${window.location.origin}/tech/${encodeURIComponent(id)}`;
  try {
    await navigator.clipboard.writeText(url);
    toast.success("Link copied");
  } catch {
    toast.error("Could not copy the link");
  }
}
