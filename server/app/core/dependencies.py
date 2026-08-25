from collections.abc import AsyncGenerator

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.application.services.api_key_service import ApiKeyService
from app.application.services.market_data_service import MarketDataService
from app.core.database import get_db_session
from app.infrastructure.persistence.repositories import (
    SqlAlchemyDailyMetricsRepository,
    SqlAlchemyDailyPriceRepository,
    SqlAlchemySymbolMetaRepository,
    SqlAlchemySyncRunRepository,
)


async def get_market_data_service(
    session: AsyncSession = Depends(get_db_session),
) -> AsyncGenerator[MarketDataService, None]:
    yield MarketDataService(
        prices=SqlAlchemyDailyPriceRepository(session),
        sync_runs=SqlAlchemySyncRunRepository(session),
        meta=SqlAlchemySymbolMetaRepository(session),
        metrics=SqlAlchemyDailyMetricsRepository(session),
    )


async def get_api_key_service(
    session: AsyncSession = Depends(get_db_session),
) -> AsyncGenerator[ApiKeyService, None]:
    yield ApiKeyService(session)
