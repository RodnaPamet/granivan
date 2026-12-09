# Placeholder image for granivan-broker-ibkr. Build from the repository root:
#   docker build -f py/broker_ibkr/Dockerfile .
# The base is pinned by digest and built native linux/arm64 (MH-1).
FROM --platform=linux/arm64 python:3.15.0-slim@sha256:f5b92f2a669a4c347044f29367f31983280b648250ca94dea66f98c53bc87e58
WORKDIR /app
COPY py/broker_ibkr /app/py/broker_ibkr
RUN pip install --no-cache-dir --no-deps /app/py/broker_ibkr
USER nobody
CMD ["python", "-c", "import granivan_broker_ibkr; print(granivan_broker_ibkr.PACKAGE_NAME)"]
