import {
  LOGO_INPUT_MAX_BYTES,
  checkLogoUpload,
  logoOutputType,
  logoTargetSize,
} from "./brand-logo";

/**
 * Redraws a picked logo on a canvas (max 640 px long side, PNG or WebP). Re-encoding keeps the
 * file small for every visitor and drops hidden metadata such as EXIF/GPS. Browser only.
 */
export async function resizeLogo(file: File): Promise<Blob> {
  const problem = checkLogoUpload(file, LOGO_INPUT_MAX_BYTES);
  if (problem) throw new Error(problem);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("That image could not be read. Try another PNG, JPEG or WebP file.");
  }
  try {
    const { width, height } = logoTargetSize(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Your browser could not prepare the image.");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, width, height);
    const want = logoOutputType(file.type);
    const encode = (type: string) =>
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
    let blob = await encode(want);
    // Browsers without WebP encoding return PNG (or nothing); fall back to PNG explicitly.
    if (!blob || (blob.type !== "image/png" && blob.type !== "image/webp"))
      blob = await encode("image/png");
    if (!blob) throw new Error("Your browser could not prepare the image.");
    return blob;
  } finally {
    bitmap.close();
  }
}
