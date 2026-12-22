# The granivan-quant image (Step 1c): the skeleton strategy over HTTP, canonical JSON both
# ways. It holds no secret and no database role and opens no outbound connection (§3.2).
# Build from the repository root:
#   docker build -f py/quant/Dockerfile .
# The base is pinned by digest and built native linux/arm64 (MH-1). The parameter file sits
# outside the installed package (the Placements table of Phase 1); the image copies it to
# /app/py/quant/skeleton/ and the command names it. Step 7b builds the paper and live images.
FROM --platform=linux/arm64 python:3.12.16-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016

ENV UV_PYTHON_DOWNLOADS=never \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH=/opt/venv/bin:$PATH
WORKDIR /app

# uv, hash-checked as CI installs it (.github/toolchain/uv-requirements.txt).
COPY .github/toolchain/uv-requirements.txt /tmp/uv-requirements.txt
RUN python -m venv /opt/uv && /opt/uv/bin/pip install --quiet --no-cache-dir --require-hashes -r /tmp/uv-requirements.txt

# The locked workspace, installed for this package only (it and granivan-core).
COPY pyproject.toml uv.lock .python-version ./
COPY py/ py/
RUN /opt/uv/bin/uv sync --package granivan-quant --frozen --no-dev
USER nobody
CMD ["python", "-m", "granivan_quant", "--params", "/app/py/quant/skeleton/spy_skeleton.json", "--listen", "0.0.0.0:7500"]
