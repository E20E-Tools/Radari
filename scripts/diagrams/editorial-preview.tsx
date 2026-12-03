/**
 * Render the editorial diagrams from the Architecture tab with the light-theme colours.
 *
 *   bun scripts/diagrams/editorial-preview.tsx            writes diagrams/system-map.svg and
 *                                                          diagrams/domain-map.svg (for GitHub)
 *   bun scripts/diagrams/editorial-preview.tsx <dir>      also writes standalone HTML pages there
 *                                                          for the diagram-design checkers
 *                                                          (self_check.py, verify_geometry.py,
 *                                                          export_png.py)
 *
 * The app renders the same components with CSS variables, so it follows dark mode and themes.
 * EditorialDiagrams.test.tsx fails when the committed SVG files no longer match this render.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { DomainMap, SystemMap } from "../../src/components/manage/sections/EditorialDiagrams";
import { CHECK_PALETTE } from "../../src/components/manage/sections/editorial-diagrams.model";
import schemaStats from "../../diagrams/database-schema-stats.json";
import foreignKeys from "../../diagrams/database-schema-fks.json";

export interface EditorialFile {
  slug: string;
  title: string;
  svg: string;
}

/** Standalone SVG text for each editorial diagram (file content, ending in a newline). */
export function editorialSvgs(): EditorialFile[] {
  return [
    {
      slug: "system-map",
      title: "Tech Radar system map",
      svg: renderToStaticMarkup(<SystemMap p={CHECK_PALETTE} id="system-map" />) + "\n",
    },
    {
      slug: "domain-map",
      title: "Database domains and the keys between them",
      svg:
        renderToStaticMarkup(
          <DomainMap
            p={CHECK_PALETTE}
            id="domain-map"
            data={{ unlinked: schemaStats.unlinked, foreignKeys }}
          />,
        ) + "\n",
    },
  ];
}

function page(title: string, svg: string) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<style>
  body { margin: 0; padding: 2rem; background: ${CHECK_PALETTE.paper}; color: ${CHECK_PALETTE.ink};
    font-family: ${CHECK_PALETTE.sans}; }
  .wrap { overflow-x: auto; }
</style>
</head>
<body>
<h1 style="font-size:1.25rem">${title}</h1>
<div class="wrap">${svg}</div>
</body>
</html>
`;
}

if (import.meta.main) {
  const repoDiagrams = join(import.meta.dir, "../../diagrams");
  const out = process.argv[2];
  if (out) mkdirSync(out, { recursive: true });
  for (const f of editorialSvgs()) {
    writeFileSync(join(repoDiagrams, `${f.slug}.svg`), f.svg);
    console.log(join(repoDiagrams, `${f.slug}.svg`));
    if (out) {
      writeFileSync(join(out, `${f.slug}.html`), page(f.title, f.svg));
      console.log(join(out, `${f.slug}.html`));
    }
  }
}
