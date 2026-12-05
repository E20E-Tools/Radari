import { describe, expect, it } from "bun:test";
import {
  assertHomeImagesAllowed,
  defaultHomeLayout,
  homeImageAllowed,
  HOME_IMAGE_SOURCE_ERROR,
  publishedHomeLayout,
  type HomeBlock,
  type HomeLayout,
} from "./home-layout";
import { backendImageSources, pageCsp } from "./page-security";

const BACKEND = "https://abcd.supabase.co";
const imgSrc = (csp: string) => csp.split("; ").find((d) => d.startsWith("img-src"));

function withImage(src: string): HomeLayout {
  const layout = defaultHomeLayout();
  const block: HomeBlock = {
    id: "custom-image",
    type: "image",
    visible: true,
    removed: false,
    order: 20,
    desktop: { span: 12, align: "stretch" },
    tablet: { span: 12, align: "stretch" },
    mobile: { span: 12, align: "stretch" },
    style: {},
    props: { src, alt: "Team photo" },
  };
  layout.screens.welcome.blocks.push(block);
  return layout;
}

describe("Home image sources and CSP img-src (review 2026-12-04 S-4)", () => {
  it("img-src allows the site and the backend storage origin only", () => {
    expect(imgSrc(pageCsp("abc", false, BACKEND))).toBe(`img-src 'self' data: blob: ${BACKEND}`);
    expect(imgSrc(pageCsp("abc", false, BACKEND))).not.toContain("https:;");
    expect(pageCsp("abc", false, BACKEND)).not.toMatch(/img-src[^;]* https:(;|$)/);
    expect(backendImageSources("https://db.example.org:8443/rest")).toBe(
      "https://db.example.org:8443",
    );
    expect(backendImageSources("")).toBe("https://*.supabase.co");
  });
  it("accepts branding images and storage files, rejects other hosts", () => {
    expect(homeImageAllowed(undefined, BACKEND)).toBe(true);
    expect(homeImageAllowed(`${BACKEND}/storage/v1/object/public/brand/a.png`, BACKEND)).toBe(true);
    expect(homeImageAllowed("https://images.example.com/a.png", BACKEND)).toBe(false);
    expect(homeImageAllowed("https://abcd.supabase.co.evil.com/a.png", BACKEND)).toBe(false);
    expect(homeImageAllowed("http://abcd.supabase.co/a.png", BACKEND)).toBe(false);
  });
  it("saving rejects an outside image; reading still loads the layout", () => {
    const outside = withImage("https://images.example.com/a.png");
    expect(() => assertHomeImagesAllowed(outside, BACKEND)).toThrow(HOME_IMAGE_SOURCE_ERROR);
    expect(() =>
      assertHomeImagesAllowed(withImage(`${BACKEND}/storage/v1/object/public/a.png`), BACKEND),
    ).not.toThrow();
    // A layout saved before this change keeps loading instead of falling back to the default.
    expect(publishedHomeLayout({ published: outside })).not.toBeNull();
  });
});
