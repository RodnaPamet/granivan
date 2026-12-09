# Placeholder image for granivan-broker-alpaca. Build from the repository root:
#   docker build -f py/broker_alpaca/Dockerfile .
# The base is pinned by digest and built native linux/arm64 (MH-1).
FROM --platform=linux/arm64 python:3.15.0-slim@sha256:f5b92f2a669a4c347044f29367f31983280b648250ca94dea66f98c53bc87e58
WORKDIR /app
COPY py/broker_alpaca /app/py/broker_alpaca
RUN pip install --no-cache-dir --no-deps /app/py/broker_alpaca
USER nobody
CMD ["python", "-c", "import granivan_broker_alpaca; print(granivan_broker_alpaca.PACKAGE_NAME)"]
