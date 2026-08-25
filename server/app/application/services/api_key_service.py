"""External/MCP API key issuance + validation.

Separate from Clerk (dashboard login sessions) by design: Clerk answers
"is a human signed in," this answers "is this an authorized external
caller." Keys are hashed at rest (SHA-256) -- the raw value is returned
once, at creation, and never stored or shown again.
"""

from __future__ import annotations

import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.persistence.models import ApiKeyModel

_KEY_PREFIX = "aeth_"


@dataclass(frozen=True, slots=True)
class ApiKeyRecord:
    id: str
    key_prefix: str
    owner_user_id: str
    label: str
    scopes: tuple[str, ...]
    rate_limit_per_minute: int
    created_at: datetime
    last_used_at: datetime | None
    revoked_at: datetime | None


def _hash(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode()).hexdigest()


class ApiKeyService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    def _to_record(self, row: ApiKeyModel) -> ApiKeyRecord:
        return ApiKeyRecord(
            id=str(row.id),
            key_prefix=row.key_prefix,
            owner_user_id=row.owner_user_id,
            label=row.label,
            scopes=tuple(s for s in row.scopes.split(",") if s),
            rate_limit_per_minute=row.rate_limit_per_minute,
            created_at=row.created_at,
            last_used_at=row.last_used_at,
            revoked_at=row.revoked_at,
        )

    async def create(
        self, *, owner_user_id: str, label: str, scopes: list[str], rate_limit_per_minute: int = 60
    ) -> tuple[ApiKeyRecord, str]:
        """Returns (record, raw_key) -- raw_key is shown to the caller exactly once."""
        raw_key = f"{_KEY_PREFIX}{secrets.token_urlsafe(32)}"
        row = ApiKeyModel(
            key_hash=_hash(raw_key),
            key_prefix=raw_key[:12],
            owner_user_id=owner_user_id,
            label=label,
            scopes=",".join(scopes) or "read",
            rate_limit_per_minute=rate_limit_per_minute,
        )
        self._session.add(row)
        await self._session.commit()
        await self._session.refresh(row)
        return self._to_record(row), raw_key

    async def list_for_owner(self, owner_user_id: str) -> list[ApiKeyRecord]:
        stmt = (
            select(ApiKeyModel)
            .where(ApiKeyModel.owner_user_id == owner_user_id)
            .order_by(ApiKeyModel.created_at.desc())
        )
        result = await self._session.execute(stmt)
        return [self._to_record(r) for r in result.scalars().all()]

    async def revoke(self, key_id: str, *, owner_user_id: str) -> bool:
        stmt = (
            update(ApiKeyModel)
            .where(ApiKeyModel.id == key_id)
            .where(ApiKeyModel.owner_user_id == owner_user_id)
            .where(ApiKeyModel.revoked_at.is_(None))
            .values(revoked_at=datetime.now())
        )
        result = await self._session.execute(stmt)
        await self._session.commit()
        return result.rowcount > 0

    async def validate(self, raw_key: str) -> ApiKeyRecord | None:
        """Looks up an active (non-revoked) key by its hash and stamps last_used_at."""
        stmt = select(ApiKeyModel).where(ApiKeyModel.key_hash == _hash(raw_key))
        result = await self._session.execute(stmt)
        row = result.scalar_one_or_none()
        if row is None or row.revoked_at is not None:
            return None
        row.last_used_at = datetime.now()
        await self._session.commit()
        return self._to_record(row)
