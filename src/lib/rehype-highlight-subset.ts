// Syntax highlighting for ADR markdown with only the languages ADRs use. rehype-highlight always
// bundles lowlight's 37 "common" grammars (it imports them as its default), which was the largest
// part of the lazy ADR chunk (review 2026-12-04 L-3). Same output classes (`hljs`, `hljs-*`).
import type { Element, ElementContent, Root } from "hast";
import { toText } from "hast-util-to-text";
import { createLowlight } from "lowlight";
import { visit } from "unist-util-visit";
import bash from "highlight.js/lib/languages/bash";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import plaintext from "highlight.js/lib/languages/plaintext";
import python from "highlight.js/lib/languages/python";
import shell from "highlight.js/lib/languages/shell";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

export const ADR_LANGUAGES = {
  bash,
  csharp,
  css,
  diff,
  dockerfile,
  go,
  ini,
  java,
  javascript,
  json,
  markdown,
  plaintext,
  python,
  shell,
  sql,
  typescript,
  xml,
  yaml,
};

const lowlight = createLowlight(ADR_LANGUAGES);

function language(node: Element): string | false | undefined {
  const list = node.properties["className"];
  if (!Array.isArray(list)) return undefined;
  for (const value of list) {
    const name = String(value);
    if (name === "no-highlight" || name === "nohighlight") return false;
    if (name.startsWith("lang-")) return name.slice(5);
    if (name.startsWith("language-")) return name.slice(9);
  }
  return undefined;
}

/** Highlights `<pre><code class="language-x">` blocks; unknown or unmarked languages stay plain. */
export default function rehypeHighlightSubset() {
  return (tree: Root) => {
    visit(tree, "element", (node, _index, parent) => {
      if (
        node.tagName !== "code" ||
        !parent ||
        parent.type !== "element" ||
        parent.tagName !== "pre"
      )
        return;
      const lang = language(node);
      if (!lang || !lowlight.registered(lang)) return;
      const classes = Array.isArray(node.properties["className"])
        ? node.properties["className"]
        : [];
      if (!classes.includes("hljs")) node.properties["className"] = ["hljs", ...classes];
      try {
        const result = lowlight.highlight(lang, toText(node, { whitespace: "pre" }));
        if (result.children.length > 0) node.children = result.children as ElementContent[];
      } catch {
        // Leave the block as plain text if a grammar fails on unusual input.
      }
    });
  };
}
