# Placeholder image for granivan-broker-ibkr. Build from the repository root:
#   docker build -f py/broker_ibkr/Dockerfile .
# The base is pinned by digest and built native linux/arm64 (MH-1).
FROM --platform=linux/arm64 python:3.12.16-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
WORKDIR /app
COPY py/broker_ibkr /app/py/broker_ibkr
RUN pip install --no-cache-dir --no-deps /app/py/broker_ibkr
USER nobody
CMD ["python", "-c", "import granivan_broker_ibkr; print(granivan_broker_ibkr.PACKAGE_NAME)"]
