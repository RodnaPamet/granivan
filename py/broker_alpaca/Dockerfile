# Placeholder image for granivan-broker-alpaca. Build from the repository root:
#   docker build -f py/broker_alpaca/Dockerfile .
# The base is pinned by digest and built native linux/arm64 (MH-1).
FROM --platform=linux/arm64 python:3.12.16-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
WORKDIR /app
COPY py/broker_alpaca /app/py/broker_alpaca
RUN pip install --no-cache-dir --no-deps /app/py/broker_alpaca
USER nobody
CMD ["python", "-c", "import granivan_broker_alpaca; print(granivan_broker_alpaca.PACKAGE_NAME)"]
