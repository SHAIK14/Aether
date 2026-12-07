from functools import lru_cache
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def normalize_database_url(raw: str) -> str:
    """Accept a provider connection string as-is (e.g. Neon's) and make it asyncpg-safe.

    Neon hands out `postgresql://…?sslmode=require&channel_binding=require`.
    asyncpg rejects both libpq params, so: force the +asyncpg driver, map
    sslmode -> ssl, drop channel_binding. Local URLs pass through unchanged.
    """
    url = raw.strip().strip('"').strip("'")
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            url = "postgresql+asyncpg://" + url[len(prefix):]
            break
    parts = urlsplit(url)
    if not parts.query:
        return url
    params = []
    for key, value in parse_qsl(parts.query, keep_blank_values=True):
        if key == "channel_binding":
            continue
        if key == "sslmode":
            key = "ssl"
        params.append((key, value))
    return urlunsplit(parts._replace(query=urlencode(params)))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+asyncpg://aether:aether@localhost:5432/aether"
    api_host: str = "0.0.0.0"
    api_port: int = 8001
    cors_origins: str = "http://localhost:3000"
    log_level: str = "INFO"
    environment: str = "development"

    kite_api_key: str = ""
    kite_access_token: str = ""

    # Web push for chart alerts (scripts/generate_vapid_keys.py). Empty = push off.
    vapid_public_key: str = ""
    vapid_private_key: str = ""
    vapid_subject: str = "mailto:alerts@localhost"

    # Angel One SmartAPI: live prices for the private chart workspace (admin only).
    angel_api_key: str = ""
    angel_client_id: str = ""
    angel_pin: str = ""
    angel_totp_secret: str = ""

    # In-process desk jobs (API lifespan). Not a system cron.
    scheduler_enabled: bool = True
    news_engine_enabled: bool = True
    scheduler_eod_after: str = "19:30"  # IST, weekdays
    scheduler_nse_interval_minutes: int = 15

    # Empty = rate limiting disabled (local dev without Redis still works).
    redis_url: str = ""
    rate_limit_per_minute: int = 120  # writes (POST/PUT/DELETE) per IP per minute
    # Reads per IP per minute. One chart switch makes ~10 reads and an 8-chart grid page ~80,
    # so this has to be roomy; it only exists to stop scrapers.
    rate_limit_read_per_minute: int = 1200

    # Empty = auth-gated routes reject everything (fail closed, not open).
    clerk_jwks_url: str = ""
    # Comma-separated Clerk user IDs. Empty = no one is admin (fail closed).
    admin_user_ids: str = ""

    @field_validator("database_url")
    @classmethod
    def _asyncpg_url(cls, v: str) -> str:
        return normalize_database_url(v)

    @property
    def admin_user_id_set(self) -> set[str]:
        return {u.strip() for u in self.admin_user_ids.split(",") if u.strip()}

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def angel_configured(self) -> bool:
        return bool(self.angel_api_key and self.angel_client_id and self.angel_pin and self.angel_totp_secret)

    @property
    def kite_configured(self) -> bool:
        return bool(self.kite_api_key and self.kite_access_token)

    @property
    def redis_configured(self) -> bool:
        return bool(self.cleaned_redis_url)

    @property
    def cleaned_redis_url(self) -> str:
        return self.redis_url.strip().strip('"').strip("'")


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
