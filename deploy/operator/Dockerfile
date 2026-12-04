# Helm-based operator for Tech Radar. Build from the repository root (one chart, no copy in git):
#   docker build -f deploy/operator/Dockerfile -t ghcr.io/e20e-tools/tech-radar-operator:<version> .
FROM quay.io/operator-framework/helm-operator:v1.42.3
LABEL org.opencontainers.image.source="https://github.com/E20E-Tools/tech-radar-selfhost" \
      org.opencontainers.image.description="Tech Radar operator (Helm-based)"
ENV HOME=/opt/helm
COPY deploy/operator/watches.yaml ${HOME}/watches.yaml
COPY deploy/helm/tech-radar ${HOME}/helm-charts/tech-radar
WORKDIR ${HOME}
