export const ARCHY_MUTE_KEY = "archy-voice-muted-v1";
export function voiceAllowed(
  muted: boolean,
  reducedMotion: boolean,
  assistantFocused: boolean,
): boolean {
  return !muted && !reducedMotion && !assistantFocused;
}
/** All delayed greeting work belongs to the mounted mascot. */
export function createArchyCleanup() {
  const cleanups = new Set<() => void>();
  return {
    add(cleanup: () => void) {
      cleanups.add(cleanup);
    },
    clear() {
      for (const cleanup of cleanups) cleanup();
      cleanups.clear();
    },
  };
}
