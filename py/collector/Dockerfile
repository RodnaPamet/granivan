# Placeholder image for granivan-collector. Build from the repository root:
#   docker build -f py/collector/Dockerfile .
# The base is pinned by digest and built native linux/arm64 (MH-1).
FROM --platform=linux/arm64 python:3.12.16-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
WORKDIR /app
COPY py/collector /app/py/collector
RUN pip install --no-cache-dir --no-deps /app/py/collector
USER nobody
CMD ["python", "-c", "import granivan_collector; print(granivan_collector.PACKAGE_NAME)"]
