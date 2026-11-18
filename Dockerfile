# Open Vinyl API (api.openvinyl.dev). Serves the catalog; loaders and the catalog build run elsewhere.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/opt/venv PATH="/opt/venv/bin:$PATH"
COPY --from=ghcr.io/astral-sh/uv:0.9.7 /uv /usr/local/bin/uv
WORKDIR /app

# Dependencies first so code changes don't reinstall them.
COPY pyproject.toml uv.lock README.md ./
RUN uv sync --frozen --no-dev --no-install-project
# Cover photo matching: CPU-only PyTorch (the default wheels bundle CUDA, ~2 GB more), then CLIP.
RUN uv pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision \
 && uv pip install "open-clip-torch>=4.2.2" "pillow>=13.0.0"
# Bake the CLIP weights into the image so the first /v1/identify doesn't download ~600 MB.
RUN python -c "import open_clip; open_clip.create_model_and_transforms('ViT-B-32', pretrained='laion2b_s34b_b79k')"

COPY src ./src
COPY db ./db
RUN uv sync --frozen --no-dev

# One process: rate-limit buckets live in memory (see docs/design.md). Railway sets $PORT.
CMD ["sh", "-c", "uvicorn openvinyl.api:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
