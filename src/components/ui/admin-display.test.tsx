import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DeltaBadge,
  EmptyState,
  FilterChip,
  PartitionBar,
  StatBar,
  StatusBadge,
  Timeline,
} from "./admin-display";

test("delta badge shows direction in text and tone only when a direction is judged", () => {
  const up = renderToStaticMarkup(<DeltaBadge value={3} label="moved in" good />);
  expect(up).toContain('data-tone="success"');
  expect(up).toContain("+3 moved in");
  const down = renderToStaticMarkup(<DeltaBadge value={-2} label="vs last period" good={false} />);
  expect(down).toContain('data-tone="danger"');
  expect(down).toContain("−2 vs last period");
  expect(renderToStaticMarkup(<DeltaBadge value={4} label="new" />)).toContain(
    'data-tone="neutral"',
  );
});

test("partition bar is one image with a full text alternative and skips empty parts", () => {
  const html = renderToStaticMarkup(
    <PartitionBar
      title="Tools"
      parts={[
        { key: "a", label: "Adopt", value: 2, color: "red" },
        { key: "h", label: "Hold", value: 0, color: "blue" },
      ]}
    />,
  );
  expect(html).toContain('role="img"');
  expect(html).toContain('aria-label="Tools: Adopt 2, Hold 0"');
  expect(html.match(/flex:2 1 0/g)?.length).toBe(1);
  expect(html).not.toContain("background-color:blue");
});

test("stat bar is a labelled description list; status badge text carries the meaning", () => {
  const html = renderToStaticMarkup(
    <StatBar label="By ring" stats={[{ label: "Adopt", value: 7, marker: "green" }]} />,
  );
  expect(html).toContain('<dl aria-label="By ring"');
  expect(html).toContain("<dt");
  expect(html).toMatch(/<dd[^>]*>7<\/dd>/);
  expect(renderToStaticMarkup(<StatusBadge tone="warning">Review overdue</StatusBadge>)).toContain(
    "Review overdue",
  );
});

test("filter chip remove button is named; empty state and timeline render their parts", () => {
  const chip = renderToStaticMarkup(<FilterChip name="Ring" value="Adopt" onRemove={() => {}} />);
  expect(chip).toContain('aria-label="Remove filter Ring: Adopt"');
  const empty = renderToStaticMarkup(
    <EmptyState title="Nothing here" actions={<button type="button">Add</button>}>
      Try again
    </EmptyState>,
  );
  expect(empty).toContain("Nothing here");
  expect(empty).toContain("Try again");
  const tl = renderToStaticMarkup(
    <Timeline
      label="Recent"
      events={[
        { key: "1", title: "A", when: "2026-11-01" },
        { key: "2", title: "B", when: "2026-10-01" },
      ]}
    />,
  );
  expect(tl).toContain('<ol aria-label="Recent"');
  // Only the first of two events draws a connector line.
  expect(tl.match(/w-0\.5 flex-1/g)?.length).toBe(1);
});
