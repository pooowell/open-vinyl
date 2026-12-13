"""Vercel Functions entrypoint for the Open Vinyl FastAPI application."""

from __future__ import annotations

import sys
from pathlib import Path

_src = str(Path(__file__).resolve().parent / "src")
if _src not in sys.path:
    sys.path.insert(0, _src)

from openvinyl.api import app  # noqa: E402, F401
