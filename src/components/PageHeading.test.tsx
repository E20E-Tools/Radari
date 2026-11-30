import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PageHeading } from "./PageHeading";

describe("PageHeading", () => {
  test("quiet keeps a real h1, hidden only from lg up", () => {
    const html = renderToStaticMarkup(<PageHeading quiet>Requests</PageHeading>);
    expect(html).toMatch(/^<h1 class="[^"]*lg:sr-only[^"]*">Requests<\/h1>$/);
    expect(html).not.toMatch(/class="sr-only/);
  });

  test("default stays a visible h1", () => {
    const html = renderToStaticMarkup(<PageHeading>Requests</PageHeading>);
    expect(html).toContain("<h1");
    expect(html).not.toContain("sr-only");
  });
});
