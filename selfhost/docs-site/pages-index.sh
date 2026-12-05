#!/bin/sh
# Tech Radar self-hosted: the root page of GitHub Pages, which is also the Helm repository
# (index.yaml). Written by selfhost/scripts/publish-chart.sh and the docs workflow.
URL=https://e20e-tools.github.io/tech-radar-selfhost
cat <<HTML
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Tech Radar self-hosted</title>
<meta http-equiv="refresh" content="0; url=docs/"><link rel="canonical" href="docs/"></head>
<body><h1>Tech Radar self-hosted</h1>
<p><a href="docs/">Installation guide</a></p>
<p>Helm repository:</p>
<pre>helm repo add tech-radar $URL
helm install tech-radar tech-radar/tech-radar -n tech-radar --create-namespace --set siteUrl=https://radar.example.com</pre></body></html>
HTML
