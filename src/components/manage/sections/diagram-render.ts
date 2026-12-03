/**
 * Downloads for the Architecture tab. The diagrams are SVG and PNG files drawn ahead of time by
 * scripts/diagrams/generate.py, so the app ships images only (no diagram engine in the bundle).
 */
export function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  download(url, filename);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Same-site file (diagram asset or blob) saved under a readable name. */
export function download(href: string, filename: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  a.rel = "noopener";
  document.body.append(a);
  a.click();
  a.remove();
}
