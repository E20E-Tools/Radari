import { describe, expect, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AdrMarkdown } from "@/components/AdrMarkdown";
import { ADR_LANGUAGES } from "./rehype-highlight-subset";

const html = (md: string) => renderToStaticMarkup(createElement(AdrMarkdown, { markdown: md }));

describe("ADR code highlighting (language subset)", () => {
  test("a registered language gets hljs classes like rehype-highlight", () => {
    const out = html("```ts\nconst answer: number = 42;\n```");
    expect(out).toContain('class="hljs language-ts"');
    expect(out).toContain('class="hljs-keyword"');
    expect(out).toContain('class="hljs-number"');
  });
  test("yaml, json, sql and bash are highlighted", () => {
    for (const [lang, code] of [
      ["yaml", "name: radar"],
      ["json", '{"a": 1}'],
      ["sql", "select 1"],
      ["bash", "echo hi"],
    ])
      expect(html(`\`\`\`${lang}\n${code}\n\`\`\``)).toContain("hljs-");
  });
  test("an unregistered language and unmarked blocks stay plain text", () => {
    for (const md of ["```cobol\nDISPLAY 'HI'.\n```", "```\nplain\n```"]) {
      const out = html(md);
      expect(out).not.toContain("hljs");
    }
  });
  test("code text is escaped, never turned into markup", () => {
    const out = html("```xml\n<script>alert(1)</script>\n```");
    expect(out).not.toContain("<script>");
    expect(out).toContain("&lt;");
  });
  test("the subset stays small", () => {
    expect(Object.keys(ADR_LANGUAGES).length).toBeLessThanOrEqual(20);
  });
});
