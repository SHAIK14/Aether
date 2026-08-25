from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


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

    # In-process desk jobs (API lifespan). Not a system cron.
    scheduler_enabled: bool = True
    scheduler_eod_after: str = "19:30"  # IST, weekdays
    scheduler_nse_interval_minutes: int = 15

    # Empty = rate limiting disabled (local dev without Redis still works).
    redis_url: str = ""
    rate_limit_per_minute: int = 120

    # Empty = auth-gated routes reject everything (fail closed, not open).
    clerk_jwks_url: str = ""
    # Comma-separated Clerk user IDs. Empty = no one is admin (fail closed).
    admin_user_ids: str = ""

    @property
    def admin_user_id_set(self) -> set[str]:
        return {u.strip() for u in self.admin_user_ids.split(",") if u.strip()}

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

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
