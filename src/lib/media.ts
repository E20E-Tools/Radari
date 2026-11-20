import booklet from "@/assets/documents/help-booklet.pdf.asset.json";
import archyHero from "@/assets/archy/archy-hero.png.asset.json";
import archyModel from "@/assets/archy/archy-v2.glb.asset.json";
import introVideo from "@/assets/videos/e20e-tech-radar-intro-60s.mp4.asset.json";

/**
 * Large media served by this site from public/media (fetched once with `bun run setup:media`).
 * The *.asset.json records describe where the original files were hosted and their exact size.
 */
const fileOf = (a: { url: string }) => a.url.slice(a.url.lastIndexOf("/") + 1);

export const MEDIA = {
  introVideo: `/media/${fileOf(introVideo)}`,
  /** Archy with the extra moves (Think, Study, Exercise, Sport) added to the original rig. */
  archyModel: `/media/${fileOf(archyModel)}`,
  archyHero: `/media/${fileOf(archyHero)}`,
  helpBooklet: `/media/${fileOf(booklet)}`,
} as const;

export const HOSTED_MEDIA = [introVideo, archyModel, archyHero, booklet].map((a) => ({
  url: a.url,
  file: fileOf(a),
  size: Number((a as { size?: number }).size ?? 0),
}));
