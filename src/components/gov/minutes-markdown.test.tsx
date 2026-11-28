import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import MinutesMarkdown from "./MinutesMarkdown";

test("formatted minutes render the allowed subset, keep lines and drop unsafe links", () => {
  const html = renderToStaticMarkup(
    <MinutesMarkdown
      text={
        "## Decisions\n- **Kafka**: approved\n- _Argo_: deferred\n\nPresent: A\nAbsent: B\n\n[ADR](https://example.com/adr) [bad](javascript:alert(1))\n\n# Big\n<script>x</script>"
      }
    />,
  );
  expect(html).toContain("<h2>Decisions</h2>");
  expect(html).toContain("<strong>Kafka</strong>");
  expect(html).toContain("<em>Argo</em>");
  expect(html).toContain("<ul>");
  expect(html).toContain("Present: A<br/>");
  expect(html).toContain('href="https://example.com/adr"');
  expect(html).not.toContain("javascript:");
  expect(html).not.toContain("<h1");
  expect(html).not.toContain("<script");
});
