"""Stamps Artifact Hub annotations from CHANGELOG.md into a chart's Chart.yaml before packaging:
artifacthub.io/changes (the version's bullet points) and artifacthub.io/prerelease (from the
"(pre-release)" mark of its heading).

    python3 selfhost/ci/chart-annotations.py 0.1.13 deploy/helm/tech-radar/Chart.yaml
"""

import json
import pathlib
import re
import sys

version, chart_path = sys.argv[1], pathlib.Path(sys.argv[2])
root = pathlib.Path(__file__).resolve().parents[2]
lines = (root / "CHANGELOG.md").read_text(encoding="utf-8").splitlines()
heading, changes, current = None, [], None
for line in lines:
    if line.startswith("## "):
        if heading is not None:
            break
        if line == f"## {version}" or line.startswith(f"## {version} "):
            heading = line
        continue
    if heading is None:
        continue
    if line.startswith("- "):
        current = line[2:].strip()
        changes.append(current)
    elif line.startswith("  ") and current is not None and line.strip():
        changes[-1] = f"{changes[-1]} {line.strip()}"
if heading is None:
    sys.exit(f"no CHANGELOG.md section for {version}")

chart = chart_path.read_text(encoding="utf-8")
prerelease = "true" if "pre-release" in heading else "false"
chart = re.sub(r'artifacthub\.io/prerelease: "(true|false)"', f'artifacthub.io/prerelease: "{prerelease}"', chart)
if changes and "artifacthub.io/changes" not in chart:
    # JSON strings are valid YAML double-quoted scalars: quotes and backslashes stay safe.
    block = "  artifacthub.io/changes: |\n" + "".join(
        f"    - kind: changed\n      description: {json.dumps(c[:500])}\n" for c in changes[:25]
    )
    chart = chart.replace("annotations:\n", "annotations:\n" + block, 1)
chart_path.write_text(chart, encoding="utf-8")
print(f"{chart_path}: prerelease {prerelease}, {len(changes)} changes")
