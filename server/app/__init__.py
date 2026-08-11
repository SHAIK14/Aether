"""Aether API — India market intelligence."""

from app.core.config import settings
from app.core.logging import configure_logging
from app.main import app

__all__ = ["app", "settings"]
