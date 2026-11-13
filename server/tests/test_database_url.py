from app.core.config import normalize_database_url


def test_neon_string_becomes_asyncpg_safe():
    raw = "postgresql://u:p@ep-x.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
    assert normalize_database_url(raw) == "postgresql+asyncpg://u:p@ep-x.aws.neon.tech/neondb?ssl=require"


def test_postgres_scheme_and_quotes_are_handled():
    assert normalize_database_url('"postgres://u:p@h/db"') == "postgresql+asyncpg://u:p@h/db"


def test_local_asyncpg_url_is_unchanged():
    url = "postgresql+asyncpg://aether:secret@localhost:5432/aether"
    assert normalize_database_url(url) == url
