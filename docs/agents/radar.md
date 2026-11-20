# Radar — agent rules

## components-03

- Dependency map uses deterministic concentric ring placement plus d3-zoom; recorded ring controls position, recorded relation types label arrows (shown for the selected node or when zoomed in; legend explains line styles), and fit includes ring boundaries to preserve semantic placement.

## components-04

- Dependency-map labels retain a readable screen-size floor; responsive viewBox and collision-aware labels/parallel paths improve narrow-screen inspection without changing relationships.

## components-05

- Ring moves use RingMoveDialog and prepareRingMove; optional unstored AI advice never supplies authorization or triggers saving, and stale advice is invalidated when its input changes.

## components-08

- Radar styles: RadarChart is the single engine (geometry, events, a11y, drag, labels, indicators); `components/radar/styles/*` renderers only draw visuals with theme tokens; markers come from pure `radar-indicators.ts`; style resolves personal → site → pulse and never gates data.

## components-12

- Signature design themes: only the home radar is wrapped in `radar/RadarStage` (registry in `radar/stage/registry.ts`: in-SVG Decor + optional Outer layout); RadarChart reads the stage via context and stays unchanged without it. Decor is aria-hidden, click-through and print-hidden; entrance runs once per page load via `data-radar-intro`; paired radar styles are personal-only because the public site setting allows the original five. Per-blip indicator kinds reach renderers/decor (`kinds`) as visual input only; 3D tilt is a stage-registry flag that must match the theme's `stage3d` meta (registry test).

## components-13

- Radar style renderers that need named components or hooks keep them in `styles/<id>-parts.tsx` (components only) and the `RadarStyleRenderer` object in `styles/<id>.tsx`, so fast-refresh lint stays clean; shared pure maths for styles lives in `lib/radar-momentum.ts`/`lib/radar-energy.ts` with tests. Sweep-synchronised effects use SMIL on the shared SVG clock so blips loaded later stay in step.

## components-14

- Signature stages drop backdrop blur over animated scenes (radar card, sticky header) because per-frame re-blur was the main frame-rate cost; picker hover/focus previews never write storage.

## components-15

- Home radar width comes from `useFitRadarWidth` (tested `fitRadarHeight`: owner-set fraction of the height below the header, never taller than the room below the filters so the card needs no scrolling; admin size % scales it; `max-width:100%` caps it); the filter bar takes the same width so edges align. Hover/focus relationship lines use `lib/radar-relations.ts`; everyone, guests included, reads the definer `radar_relations_public` (source/target/type between public technologies, off with the dependencies feature); if it is ever unavailable (null) only role holders fall back to the private `["stewardship"]` query. Lines are aria-hidden, print-hidden and never change data.

## new-status-expiry

- The displayed change status comes only from `item-status.ts` (`effectiveStatus`): "new" shows as "no-change" after `NEW_STATUS_DAYS` from first appearance (earliest of the public `radar_item_status_dates()` date and the timeline) or after any completed review. The store exposes displayed `items` and stored `storedItems`; writes restore untouched stored statuses and backups use stored data. Why: one rule for every view without rewriting item data or history.
