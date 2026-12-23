# Placeholder image for granivan-broker-alpaca. Build from the repository root:
#   docker build -f py/broker_alpaca/Dockerfile .
# The base is pinned by digest and built native linux/arm64 (MH-1).
FROM --platform=linux/arm64 python:3.12.16-slim@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
WORKDIR /app
COPY py/broker_alpaca /app/py/broker_alpaca
RUN pip install --no-cache-dir --no-deps /app/py/broker_alpaca
USER nobody
CMD ["python", "-c", "import granivan_broker_alpaca; print(granivan_broker_alpaca.PACKAGE_NAME)"]
