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

# Single container entrypoint for self-hosters (set PORT as needed; optional UPSTASH_REDIS_REST_*
# enables shared multi-replica rate limits). --no-proxy-headers avoids trusting spoofed leading
# X-Forwarded-For values; api.client_ip reads trusted proxy headers instead.
CMD ["sh", "-c", "uvicorn openvinyl.api:app --host 0.0.0.0 --port ${PORT:-8000} --no-proxy-headers"]
