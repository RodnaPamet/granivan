# The dev stack's Python image (Step 1a2): the replay clock, the fake brokers, the fake model
# servers, the seed command and the smoke test. Development only. The base is pinned by its
# index digest, on the Python minor every package names, built native linux/arm64 (MH-1).
FROM --platform=linux/arm64 python:3.12.16-slim-trixie@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016

ENV UV_PYTHON_DOWNLOADS=never \
    UV_LINK_MODE=copy \
    UV_PROJECT_ENVIRONMENT=/opt/venv \
    PATH=/opt/venv/bin:$PATH
WORKDIR /app

# uv, hash-checked as CI installs it (.github/toolchain/uv-requirements.txt).
COPY .github/toolchain/uv-requirements.txt /tmp/uv-requirements.txt
RUN python -m venv /opt/uv && /opt/uv/bin/pip install --quiet --no-cache-dir --require-hashes -r /tmp/uv-requirements.txt

# The locked workspace.
COPY pyproject.toml uv.lock .python-version ./
COPY py/ py/
RUN /opt/uv/bin/uv sync --all-packages --frozen --no-dev
