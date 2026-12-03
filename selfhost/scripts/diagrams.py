#!/usr/bin/env python3
"""Draw the self-host diagrams in selfhost/diagrams/ with upstream's renderer.

Uses the render stage of scripts/diagrams/generate.py unchanged: Mermaid from node_modules inside a
local headless Chromium with every network request blocked, so nothing is sent to an outside
rendering service. Needs: pip install playwright; python -m playwright install chromium; bun install.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DIAGRAMS = ["selfhost-services", "selfhost-operations"]


def main() -> None:
    spec = importlib.util.spec_from_file_location("generate", ROOT / "scripts" / "diagrams" / "generate.py")
    gen = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gen)
    gen.OUT = ROOT / "selfhost" / "diagrams"
    gen.RENDER = DIAGRAMS
    gen.stage_render()


if __name__ == "__main__":
    sys.exit(main())
