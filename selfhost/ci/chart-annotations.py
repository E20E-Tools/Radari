"""Stamps Artifact Hub annotations from CHANGELOG.md into a chart's Chart.yaml before packaging:
artifacthub.io/changes (the version's bullet points) and artifacthub.io/prerelease (from the
"(pre-release)" mark of its heading).

    python3 selfhost/ci/chart-annotations.py 0.1.13 deploy/helm/tech-radar/Chart.yaml [FINGERPRINT]

With a GPG key fingerprint (the chart is signed), it also stamps artifacthub.io/signKey.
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



def kind(change: str) -> tuple[str, str]:
    """Artifact Hub change kind: an explicit "[added]", "[fixed]", "[removed]", "[deprecated]" or
    "[security]" at the start of the changelog entry (removed from the text), else "changed".
    Explicit only: guessing from the wording marked a release as a security update by mistake."""
    m = re.match(r"\[(added|changed|deprecated|removed|fixed|security)\]\s*", change)
    return (m.group(1), change[m.end():]) if m else ("changed", change)


chart = chart_path.read_text(encoding="utf-8")
prerelease = "true" if "pre-release" in heading else "false"
chart = re.sub(r'artifacthub\.io/prerelease: "(true|false)"', f'artifacthub.io/prerelease: "{prerelease}"', chart)
if changes and "artifacthub.io/changes" not in chart:
    # JSON strings are valid YAML double-quoted scalars: quotes and backslashes stay safe.
    block = "  artifacthub.io/changes: |\n" + "".join(
        f"    - kind: {k}\n      description: {json.dumps(text[:500])}\n"
        for k, text in map(kind, changes[:25])
    )
    chart = chart.replace("annotations:\n", "annotations:\n" + block, 1)
# Signed charts (.prov, GPG): the key's fingerprint and where its public half is published.
fingerprint = sys.argv[3] if len(sys.argv) > 3 else ""
if fingerprint and "artifacthub.io/signKey" not in chart:
    if not re.fullmatch(r"[0-9A-F]{40}", fingerprint):
        sys.exit(f"not a GPG fingerprint: {fingerprint}")
    block = (
        "  artifacthub.io/signKey: |\n"
        f"    fingerprint: {fingerprint}\n"
        "    url: https://e20e-tools.github.io/tech-radar-selfhost/pgp-public-key.asc\n"
    )
    chart = chart.replace("annotations:\n", "annotations:\n" + block, 1)
chart_path.write_text(chart, encoding="utf-8")
print(f"{chart_path}: prerelease {prerelease}, {len(changes)} changes")
