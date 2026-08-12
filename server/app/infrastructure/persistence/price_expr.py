"""Split/bonus-adjusted price expressions for analytics (display OHLC stays raw)."""

from sqlalchemy import ColumnElement

from app.infrastructure.persistence.models import DailyPriceModel

# Multiply raw prints by adj_factor (1.0 when no bonus/split behind the bar).
adj_close: ColumnElement = DailyPriceModel.close * DailyPriceModel.adj_factor
adj_high: ColumnElement = DailyPriceModel.high * DailyPriceModel.adj_factor
adj_low: ColumnElement = DailyPriceModel.low * DailyPriceModel.adj_factor
