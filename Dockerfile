# Open Vinyl API (api.openvinyl.dev). Serves the catalog; loaders and the catalog build run elsewhere.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/opt/venv PATH="/opt/venv/bin:$PATH"
COPY --from=ghcr.io/astral-sh/uv:0.9.7 /uv /usr/local/bin/uv
WORKDIR /app

# Dependencies first so code changes don't reinstall them.
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project
# Cover photo matching (/v1/identify) is off on the hosted API for now: it needs PyTorch + CLIP
# (~2 GB image, ~1 GB RAM) and only ~1% of albums have an indexed cover. To turn it on, install the
# extra here (CPU wheels: --index-url https://download.pytorch.org/whl/cpu torch torchvision, then
# open-clip-torch pillow) and publish cover.embedding.

COPY src ./src
COPY db ./db
RUN uv sync --frozen --no-dev

# One process: rate-limit buckets live in memory (see docs/design.md). Railway sets $PORT.
# No --proxy-headers: it would trust the first X-Forwarded-For entry, which callers control.
# api.client_ip reads the entry Railway's proxy appends instead.
CMD ["sh", "-c", "uvicorn openvinyl.api:app --host 0.0.0.0 --port ${PORT:-8000} --no-proxy-headers"]
