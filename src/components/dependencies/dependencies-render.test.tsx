import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FocusView } from "./FocusView";
import { GroupedMap } from "./GroupedMap";
import { layoutGroupedMap, type MapEdge } from "@/lib/dependency-map";
import type { RadarItem } from "@/lib/radar-types";

const items = [
  { id: "argo", name: "Argo CD", quadrant: "tools", ring: "adopt" },
  { id: "docker", name: "Docker", quadrant: "platforms", ring: "adopt" },
  { id: "flux", name: "Flux CD", quadrant: "tools", ring: "trial" },
  { id: "backstage", name: "Backstage", quadrant: "tools", ring: "assess" },
] as RadarItem[];
const edges: MapEdge[] = [
  { source: "argo", target: "docker", type: "depends_on", note: "Deploys images" },
  { source: "argo", target: "flux", type: "alternative_to", note: "" },
  { source: "backstage", target: "argo", type: "built_on", note: "" },
];
const layout = layoutGroupedMap(items, [
  { id: "platforms", label: "Platforms" },
  { id: "tools", label: "Tools" },
]);

describe("dependency views render", () => {
  test("grouped map draws boxes, cards, typed links and link handles for editors", () => {
    const html = renderToStaticMarkup(
      <GroupedMap
        layout={layout}
        edges={edges}
        selected=""
        canLink
        onOpen={() => {}}
        onLink={() => {}}
      />,
    );
    expect(html).toContain("Platforms");
    expect(html).toContain("Argo CD");
    expect((html.match(/data-node-id=/g) ?? []).length).toBe(4);
    expect((html.match(/data-link-handle/g) ?? []).length).toBe(4);
    expect(html).toContain("#7F77DD");
    expect(html).toContain('aria-label="Argo CD · ');
  });

  test("viewers get no link handles", () => {
    const html = renderToStaticMarkup(
      <GroupedMap
        layout={layout}
        edges={edges}
        selected="argo"
        canLink={false}
        onOpen={() => {}}
        onLink={() => {}}
      />,
    );
    expect(html).not.toContain("data-link-handle");
    expect(html).toContain("depends on");
  });

  test("focus view lists uses, used by and related", () => {
    const html = renderToStaticMarkup(
      <FocusView
        item={items[0]!}
        edges={edges}
        nameOf={(id) => items.find((i) => i.id === id)?.name ?? id}
        onFocus={() => {}}
        onBack={() => {}}
      />,
    );
    expect(html).toContain("Docker");
    expect(html).toContain("foundation for");
    expect(html).toContain("alternative to");
    expect(html).toContain("Deploys images");
  });
});
