export const LOGIN_STYLES = [
  { id: "radar", name: "Radar" },
  { id: "split", name: "Split hero" },
  { id: "glass", name: "Glass" },
  { id: "minimal", name: "Minimal enterprise" },
  { id: "blueprint", name: "Blueprint" },
  { id: "orbit", name: "Orbit" },
] as const;

export type LoginStyle = (typeof LOGIN_STYLES)[number]["id"];
export function isLoginStyle(value: unknown): value is LoginStyle {
  return LOGIN_STYLES.some(({ id }) => id === value);
}
export function resolveLoginStyle(value: unknown): LoginStyle {
  return isLoginStyle(value) ? value : "radar";
}
