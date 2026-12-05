"""MkDocs hook: links that leave docs/en/ (e.g. ../../deploy/helm/tech-radar/values.yaml) point to
GitHub; images there (e.g. ../../selfhost/diagrams/*.svg) are served from raw.githubusercontent.com."""
import posixpath
import re

REPO = "https://github.com/E20E-Tools/tech-radar-selfhost/blob/main/"
RAW = "https://raw.githubusercontent.com/E20E-Tools/tech-radar-selfhost/main/"
LINK = re.compile(r"(!\[[^\]]*\]|\])\((?!https?:|#|mailto:)([^)\s]+)\)")


def rewrite(markdown, src_uri, raw=RAW):
    base = posixpath.dirname("docs/en/" + src_uri)

    def fix(m):
        target = posixpath.normpath(posixpath.join(base, m.group(2)))
        if target.startswith("docs/en/"):
            return m.group(0)
        image = m.group(1).startswith("!")
        return m.group(1) + "(" + (raw if image else REPO) + target + ")"

    return LINK.sub(fix, markdown)


def on_page_markdown(markdown, page, config, files):
    return rewrite(markdown, page.file.src_uri)


if __name__ == "__main__":
    # The PDF and Word guide (build-guide.sh): python3 hooks.py docs/en/FILE.md, run from the
    # repository root; images outside docs/en are read from this checkout.
    import os
    import sys

    path = sys.argv[1]
    with open(path, encoding="utf-8") as f:
        text = f.read()
    sys.stdout.write(rewrite(text, os.path.relpath(path, "docs/en").replace(os.sep, "/"), os.getcwd() + "/"))
