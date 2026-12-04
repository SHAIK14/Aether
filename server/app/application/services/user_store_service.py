"""Per-user key/value store behind the chart workspace's Storage plug."""

from __future__ import annotations

import json
import re
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.infrastructure.persistence.models import UserStoreModel

MAX_VALUE_BYTES = 512 * 1024
KEY_RE = re.compile(r"^[A-Za-z0-9:_.&-]{1,128}$")


class UserStoreError(ValueError):
    pass


def check_key(key: str) -> str:
    if not KEY_RE.match(key):
        raise UserStoreError("Key may use letters, digits and : _ . & - only (max 128).")
    return key


class UserStoreService:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def get(self, user_id: str, key: str) -> Any | None:
        check_key(key)
        row = await self._session.scalar(
            select(UserStoreModel.value).where(UserStoreModel.user_id == user_id, UserStoreModel.key == key)
        )
        return row

    async def put(self, user_id: str, key: str, value: Any) -> None:
        check_key(key)
        if len(json.dumps(value, separators=(",", ":"))) > MAX_VALUE_BYTES:
            raise UserStoreError(f"Value is larger than {MAX_VALUE_BYTES // 1024} KB.")
        stmt = insert(UserStoreModel).values(user_id=user_id, key=key, value=value)
        stmt = stmt.on_conflict_do_update(
            index_elements=[UserStoreModel.user_id, UserStoreModel.key],
            set_={"value": stmt.excluded.value, "updated_at": func.now()},
        )
        await self._session.execute(stmt)
        await self._session.commit()

    async def delete(self, user_id: str, key: str) -> None:
        check_key(key)
        row = await self._session.get(UserStoreModel, (user_id, key))
        if row is not None:
            await self._session.delete(row)
            await self._session.commit()
