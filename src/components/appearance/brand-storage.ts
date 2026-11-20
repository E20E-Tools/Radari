import { supabase } from "@/integrations/supabase/client";
import { BRAND_BUCKET, BRAND_PATH, checkLogoUpload, newBrandFileName } from "@/lib/brand-logo";
import { resizeLogo } from "@/lib/logo-resize";

/**
 * Redraws the picked logo (max 640 px, PNG/WebP, metadata stripped), uploads it to the private
 * branding bucket (admin session) and returns /brand/<file>.
 */
export async function uploadLogo(file: File): Promise<string> {
  const image = await resizeLogo(file);
  const problem = checkLogoUpload(image);
  if (problem) throw new Error(problem);
  const name = newBrandFileName(image.type);
  const { error } = await supabase.storage.from(BRAND_BUCKET).upload(name, image, {
    contentType: image.type,
    cacheControl: "31536000",
    upsert: false,
  });
  if (error) throw new Error("Upload failed — only active admins can change the logo. Try again.");
  return `${BRAND_PATH}${name}`;
}

/** Best-effort removal of a logo file we stored; the saved setting never depends on it. */
export async function removeBrandFile(name: string | null) {
  if (name)
    await supabase.storage
      .from(BRAND_BUCKET)
      .remove([name])
      .catch(() => undefined);
}
