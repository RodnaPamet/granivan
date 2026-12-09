# Placeholder image for granivan-quant. Build from the repository root:
#   docker build -f py/quant/Dockerfile .
# The base is pinned by digest and built native linux/arm64 (MH-1).
FROM --platform=linux/arm64 python:3.12.16-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
WORKDIR /app
COPY py/quant /app/py/quant
RUN pip install --no-cache-dir --no-deps /app/py/quant
USER nobody
CMD ["python", "-c", "import granivan_quant; print(granivan_quant.PACKAGE_NAME)"]
