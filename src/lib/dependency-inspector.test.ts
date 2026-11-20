import { describe, expect, test } from "bun:test";
import { matchDependencies, parseManifest } from "./dependency-inspector";
import type { RadarItem } from "./radar-types";

const item = (id: string, name: string, ring: RadarItem["ring"]) =>
  ({ id, name, ring, quadrant: "tools", history: [] }) as unknown as RadarItem;
const radar = [
  item("react", "React", "adopt"),
  item("jquery", "jQuery", "hold"),
  item("kafka", "Kafka", "trial"),
];

describe("manifest parsing", () => {
  test("package.json", () => {
    const r = parseManifest('{"dependencies":{"react":"^19"},"devDependencies":{"jquery":"3"}}');
    expect(r.ecosystem).toBe("npm");
    expect(r.deps.map((d) => d.name)).toEqual(["react", "jquery"]);
  });
  test("requirements.txt", () => {
    const r = parseManifest("# c\nDjango==5.0\nrequests>=2\n-r other.txt\n");
    expect(r.deps.map((d) => d.name)).toEqual(["Django", "requests"]);
  });
  test("pom.xml and gradle", () => {
    const pom = parseManifest(
      "<project><dependency><groupId>org.apache.kafka</groupId><artifactId>kafka-clients</artifactId><version>3.7</version></dependency></project>",
    );
    expect(pom.deps[0]!.name).toBe("org.apache.kafka:kafka-clients");
    const g = parseManifest("implementation 'org.apache.kafka:kafka-clients:3.7'");
    expect(g.ecosystem).toBe("gradle");
  });
});

describe("radar matching", () => {
  test("hold, review, adopt and unknown", () => {
    const m = matchDependencies(
      parseManifest(
        '{"dependencies":{"react":"1","jquery":"1","kafka-clients":"1","left-pad":"1"}}',
      ).deps,
      radar,
    );
    expect(m.map((x) => x.verdict)).toEqual(["adopt", "hold", "review", "unknown"]);
  });
});
