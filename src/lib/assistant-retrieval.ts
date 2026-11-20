/** Curated aliases are search terms, not facts supplied to the model. */
export const TECHNOLOGY_ALIASES: Record<string, string[]> = {
  kubernetes: ["k8s"],
  postgresql: ["postgres", "psql"],
  javascript: ["js"],
  typescript: ["ts"],
  "google cloud": ["gcp"],
  "amazon web services": ["aws"],
  azure: ["az"],
  terraform: ["tf"],
  react: ["react js", "reactjs"],
};

/** Banded optimal-string-alignment distance; adjacent transpositions count as one edit. */
export function fuzzyToken(a: string, b: string): boolean {
  const max = Math.min(a.length, b.length) >= 8 ? 2 : 1;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > max) return false;
  let previousPrevious: number[] = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = Array<number>(b.length + 1).fill(max + 1);
    row[0] = i;
    let minimum = max + 1;
    for (let j = Math.max(1, i - max); j <= Math.min(b.length, i + max); j++) {
      row[j] = Math.min(
        (previous[j] ?? max + 1) + 1,
        (row[j - 1] ?? max + 1) + 1,
        (previous[j - 1] ?? max + 1) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        row[j] = Math.min(row[j] ?? max + 1, (previousPrevious[j - 2] ?? max + 1) + 1);
      minimum = Math.min(minimum, row[j] ?? max + 1);
    }
    if (minimum > max) return false;
    previousPrevious = previous;
    previous = row;
  }
  return (previous[b.length] ?? max + 1) <= max;
}
