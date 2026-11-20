/** Site logo storage rules: private `branding` bucket, served same-origin from /brand/<file>. */
export const BRAND_BUCKET = "branding";
export const BRAND_PATH = "/brand/";
export const BRAND_MAX_BYTES = 1024 * 1024;

const FILE_RE = /^logo-[a-z0-9-]{8,64}\.(png|jpe?g|webp)$/;
const LEGACY_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;

const TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};
const EXT_FOR_TYPE: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export const isBrandFile = (name: string): boolean => FILE_RE.test(name);

/** Content type for an allowed file name; null for anything else. */
export function brandContentType(name: string): string | null {
  if (!isBrandFile(name)) return null;
  return TYPES[name.slice(name.lastIndexOf(".") + 1)] ?? null;
}

/** Allowed settings.logo values: empty, legacy data URI, or our own /brand/ path. */
export function isValidLogoValue(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  if (typeof value !== "string") return false;
  if (value.startsWith(BRAND_PATH)) return isBrandFile(value.slice(BRAND_PATH.length));
  return LEGACY_RE.test(value);
}

/** Bucket object name if `logo` points at one of our files, else null. */
export function ownedBrandFile(logo: string | undefined | null): string | null {
  if (!logo?.startsWith(BRAND_PATH)) return null;
  const name = logo.slice(BRAND_PATH.length);
  return isBrandFile(name) ? name : null;
}

/** Checks an upload before it leaves the browser; returns an error message or null. */
export function checkLogoUpload(
  file: { type: string; size: number },
  max = BRAND_MAX_BYTES,
): string | null {
  if (!EXT_FOR_TYPE[file.type]) return "Use a PNG, JPEG or WebP image (SVG is not allowed).";
  if (file.size > max) return `The logo must be ${Math.round(max / 1024 / 1024)} MB or smaller.`;
  if (file.size === 0) return "That file is empty.";
  return null;
}

/** Unique, cache-safe object name for a new upload. */
export function newBrandFileName(type: string, now = Date.now(), rand = Math.random()): string {
  const ext = EXT_FOR_TYPE[type];
  if (!ext) throw new Error("unsupported_type");
  const suffix = Math.floor(rand * 36 ** 6)
    .toString(36)
    .padStart(6, "0");
  return `logo-${now.toString(36)}-${suffix}.${ext}`;
}

/** Largest original image the picker accepts; it is redrawn smaller before upload. */
export const LOGO_INPUT_MAX_BYTES = 10 * 1024 * 1024;
/** Longest side of the stored logo, in pixels. */
export const LOGO_MAX_SIDE = 640;

/** Target size for the redrawn logo: fits within `max` on the long side, never enlarges. */
export function logoTargetSize(
  width: number,
  height: number,
  max = LOGO_MAX_SIDE,
): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new Error("invalid_image");
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Output format for the redrawn logo: PNG stays PNG (lossless, keeps transparency); others become WebP. */
export function logoOutputType(inputType: string): "image/png" | "image/webp" {
  return inputType === "image/png" ? "image/png" : "image/webp";
}

/**
 * The unsaved upload to delete when the draft logo changes again (replace, remove or discard):
 * only a file we stored that differs from the saved setting.
 */
export function unsavedUpload(draftLogo: string, savedLogo: string): string | null {
  return draftLogo !== savedLogo ? ownedBrandFile(draftLogo) : null;
}
