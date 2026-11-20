import { describe, expect, it } from "vitest";
import {
  logoTargetSize,
  logoOutputType,
  unsavedUpload,
  LOGO_INPUT_MAX_BYTES,
  brandContentType,
  checkLogoUpload,
  isBrandFile,
  isValidLogoValue,
  newBrandFileName,
  ownedBrandFile,
} from "./brand-logo";

describe("logo value validation", () => {
  it("accepts empty, legacy data URIs and our /brand/ paths", () => {
    expect(isValidLogoValue("")).toBe(true);
    expect(isValidLogoValue(undefined)).toBe(true);
    expect(isValidLogoValue("data:image/png;base64,iVBORw0K")).toBe(true);
    expect(isValidLogoValue("data:image/jpeg;base64,/9j/4A==")).toBe(true);
    expect(isValidLogoValue("data:image/webp;base64,UklGR")).toBe(true);
    expect(isValidLogoValue("/brand/logo-mh5x2k1a-abc123.png")).toBe(true);
    expect(isValidLogoValue("/brand/logo-mh5x2k1a-abc123.jpeg")).toBe(true);
  });
  it("rejects SVG, external URLs, other paths and non-strings", () => {
    expect(isValidLogoValue("data:image/svg+xml;base64,PHN2Zz4=")).toBe(false);
    expect(isValidLogoValue("https://evil.example/logo.png")).toBe(false);
    expect(isValidLogoValue("/brand/../secret.png")).toBe(false);
    expect(isValidLogoValue("/brand/logo-short.png")).toBe(false);
    expect(isValidLogoValue("/brand/logo-mh5x2k1a-abc123.svg")).toBe(false);
    expect(isValidLogoValue("javascript:alert(1)")).toBe(false);
    expect(isValidLogoValue(42)).toBe(false);
  });
});

describe("/brand file names and content types", () => {
  it("maps only allowed extensions", () => {
    expect(brandContentType("logo-12345678.png")).toBe("image/png");
    expect(brandContentType("logo-12345678.jpg")).toBe("image/jpeg");
    expect(brandContentType("logo-12345678.jpeg")).toBe("image/jpeg");
    expect(brandContentType("logo-12345678.webp")).toBe("image/webp");
    expect(brandContentType("logo-12345678.svg")).toBeNull();
    expect(brandContentType("LOGO-12345678.png")).toBeNull();
    expect(brandContentType("logo-1234567.png")).toBeNull();
    expect(brandContentType("other-12345678.png")).toBeNull();
  });
  it("generates unique valid names and spots our own files", () => {
    const a = newBrandFileName("image/png", 1, 0.1);
    const b = newBrandFileName("image/png", 2, 0.1);
    expect(isBrandFile(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(ownedBrandFile(`/brand/${a}`)).toBe(a);
    expect(ownedBrandFile("data:image/png;base64,AA==")).toBeNull();
    expect(() => newBrandFileName("image/svg+xml")).toThrow();
  });
  it("checks upload type and size", () => {
    expect(checkLogoUpload({ type: "image/svg+xml", size: 10 })).toMatch(/SVG/);
    expect(checkLogoUpload({ type: "image/png", size: 1024 * 1024 + 1 })).toMatch(/1 MB/);
    expect(checkLogoUpload({ type: "image/webp", size: 500 })).toBeNull();
  });
});

describe("logo resize helpers", () => {
  it("fits the long side within 640 px and never enlarges", () => {
    expect(logoTargetSize(3200, 930)).toEqual({ width: 640, height: 186 });
    expect(logoTargetSize(500, 2000)).toEqual({ width: 160, height: 640 });
    expect(logoTargetSize(320, 93)).toEqual({ width: 320, height: 93 });
    expect(() => logoTargetSize(0, 10)).toThrow();
  });
  it("outputs PNG for PNG, WebP otherwise", () => {
    expect(logoOutputType("image/png")).toBe("image/png");
    expect(logoOutputType("image/jpeg")).toBe("image/webp");
    expect(logoOutputType("image/webp")).toBe("image/webp");
  });
  it("accepts larger originals before resizing", () => {
    expect(
      checkLogoUpload({ type: "image/jpeg", size: 5 * 1024 * 1024 }, LOGO_INPUT_MAX_BYTES),
    ).toBeNull();
    expect(
      checkLogoUpload({ type: "image/jpeg", size: LOGO_INPUT_MAX_BYTES + 1 }, LOGO_INPUT_MAX_BYTES),
    ).toMatch(/10 MB/);
  });
});

describe("unsaved logo cleanup", () => {
  const saved = "/brand/logo-aaaaaaaa.png";
  const fresh = "/brand/logo-bbbbbbbb.webp";
  it("remove/replace/discard after a new upload deletes that upload", () => {
    expect(unsavedUpload(fresh, saved)).toBe("logo-bbbbbbbb.webp");
    expect(unsavedUpload(fresh, "")).toBe("logo-bbbbbbbb.webp");
  });
  it("never deletes the saved logo or files that are not ours", () => {
    expect(unsavedUpload(saved, saved)).toBeNull();
    expect(unsavedUpload("", saved)).toBeNull();
    expect(unsavedUpload("data:image/png;base64,AA==", saved)).toBeNull();
  });
});
