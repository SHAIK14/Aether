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

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def kite_configured(self) -> bool:
        return bool(self.kite_api_key and self.kite_access_token)


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
