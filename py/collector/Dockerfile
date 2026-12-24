# Placeholder image for granivan-collector. Build from the repository root:
#   docker build -f py/collector/Dockerfile .
# The base is pinned by digest and built native linux/arm64 (MH-1).
FROM --platform=linux/arm64 python:3.12.16-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
WORKDIR /app
COPY py/collector /app/py/collector
RUN pip install --no-cache-dir --no-deps /app/py/collector
USER nobody
CMD ["python", "-c", "import granivan_collector; print(granivan_collector.PACKAGE_NAME)"]
