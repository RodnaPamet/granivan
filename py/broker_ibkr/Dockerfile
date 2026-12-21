# The image of ibkr-read (Step 1b0), and of ibkr-orders when Step 1b2 adds it. Build from
# the repository root:
#   docker build -f py/broker_ibkr/Dockerfile .
# The base is pinned by its index digest, built native linux/arm64 (MH-1); the Python
# packages come from the locked workspace (uv.lock), this package and its dependencies only.
FROM --platform=linux/arm64 python:3.12.16-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016

ENV UV_PYTHON_DOWNLOADS=never \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH=/opt/venv/bin:$PATH
WORKDIR /app

# uv, hash-checked as CI installs it (.github/toolchain/uv-requirements.txt).
COPY .github/toolchain/uv-requirements.txt /tmp/uv-requirements.txt
RUN python -m venv /opt/uv && /opt/uv/bin/pip install --quiet --no-cache-dir --require-hashes -r /tmp/uv-requirements.txt

COPY pyproject.toml uv.lock .python-version ./
COPY py/ py/
RUN /opt/uv/bin/uv sync --package granivan-broker-ibkr --frozen --no-dev --no-editable

USER nobody
# The process name and the configuration path come from the compose file (G41).
ENTRYPOINT ["python", "-m", "granivan_broker_ibkr"]
