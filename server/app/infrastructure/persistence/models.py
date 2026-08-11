import uuid
from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class SymbolModel(Base):
    __tablename__ = "symbols"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    symbol: Mapped[str] = mapped_column(String(32), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    isin: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)
    series: Mapped[str] = mapped_column(String(8), nullable=False, default="EQ")
    kite_instrument_token: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    meta: Mapped["SymbolMetaModel | None"] = relationship(back_populates="symbol", uselist=False)
    prices: Mapped[list["DailyPriceModel"]] = relationship(back_populates="symbol")


class SymbolMetaModel(Base):
    __tablename__ = "symbol_meta"

    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), primary_key=True
    )
    sector: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    industry: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    source: Mapped[str] = mapped_column(String(64), nullable=False, default="tradingview")
    # Yahoo / fundamentals enrichment (does not replace Screener taxonomy)
    market_cap_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True, index=True)
    shares_outstanding: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    float_shares: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    enterprise_value_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    trailing_pe: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    forward_pe: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    price_to_book: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    dividend_yield: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    beta: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    yahoo_sector: Mapped[str | None] = mapped_column(String(128), nullable=True)
    yahoo_industry: Mapped[str | None] = mapped_column(String(128), nullable=True)
    fundamentals_source: Mapped[str | None] = mapped_column(String(32), nullable=True)
    fundamentals_asof: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    symbol: Mapped[SymbolModel] = relationship(back_populates="meta")


class DailyPriceModel(Base):
    __tablename__ = "daily_prices"
    __table_args__ = (
        UniqueConstraint("trading_date", "symbol_id", name="uq_daily_prices_date_symbol"),
        Index("ix_daily_prices_date_change", "trading_date", "change_pct"),
        Index("ix_daily_prices_symbol_date", "symbol_id", "trading_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    trading_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False
    )
    open: Mapped[float] = mapped_column(Numeric(14, 4), nullable=False)
    high: Mapped[float] = mapped_column(Numeric(14, 4), nullable=False)
    low: Mapped[float] = mapped_column(Numeric(14, 4), nullable=False)
    close: Mapped[float] = mapped_column(Numeric(14, 4), nullable=False)
    volume: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    prev_close: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    change_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    symbol: Mapped[SymbolModel] = relationship(back_populates="prices")


class DailyMetricsModel(Base):
    __tablename__ = "daily_metrics"
    __table_args__ = (
        UniqueConstraint("asof_date", "symbol_id", name="uq_daily_metrics_asof_symbol"),
        Index("ix_daily_metrics_asof_rs", "asof_date", "rs_rating"),
        Index("ix_daily_metrics_symbol_asof", "symbol_id", "asof_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    asof_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False
    )
    rs_rating: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rs_raw: Mapped[float | None] = mapped_column(Numeric(14, 8), nullable=True)
    ema_20: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    ema_50: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    sma_50: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    sma_200: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    peer_rank: Mapped[int | None] = mapped_column(Integer, nullable=True)
    peer_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    close: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class FundamentalsPeriodModel(Base):
    """One statement period (quarter or year) — primitives only, no derived screens."""

    __tablename__ = "fundamentals_period"
    __table_args__ = (
        UniqueConstraint(
            "symbol_id",
            "period_end",
            "period_type",
            "source",
            name="uq_fundamentals_period_sym_end_type_src",
        ),
        Index("ix_fundamentals_period_symbol_end", "symbol_id", "period_end"),
        Index("ix_fundamentals_period_end", "period_end"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False
    )
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    period_type: Mapped[str] = mapped_column(String(1), nullable=False)
    fiscal_quarter: Mapped[str | None] = mapped_column(String(2), nullable=True)
    sales_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    operating_profit_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    ebit_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    ebitda_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    pat_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    eps_basic: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    eps_diluted: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    equity_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    total_debt_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    total_assets_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    cash_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    cfo_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    capex_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="yahoo")
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class NseFilingModel(Base):
    __tablename__ = "nse_filings"
    __table_args__ = (
        UniqueConstraint("xbrl_url", name="uq_nse_filings_xbrl_url"),
        Index("ix_nse_filings_symbol", "symbol"),
        Index("ix_nse_filings_broadcast", "broadcast_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    xbrl_url: Mapped[str] = mapped_column(Text, nullable=False)
    seq_number: Mapped[str | None] = mapped_column(String(32), nullable=True)
    period_end: Mapped[date | None] = mapped_column(Date, nullable=True)
    broadcast_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    consolidated: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="ok")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


class MarketIndexModel(Base):
    __tablename__ = "market_indices"

    code: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(256), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False, default="thematic")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class IndexPriceModel(Base):
    __tablename__ = "index_prices"
    __table_args__ = (
        UniqueConstraint("trading_date", "code", name="uq_index_prices_date_code"),
        Index("ix_index_prices_date", "trading_date"),
        Index("ix_index_prices_code_date", "code", "trading_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(
        String(64), ForeignKey("market_indices.code", ondelete="CASCADE"), nullable=False
    )
    trading_date: Mapped[date] = mapped_column(Date, nullable=False)
    open: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    high: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    low: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    close: Mapped[float] = mapped_column(Numeric(14, 4), nullable=False)
    change_pct: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    volume: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    turnover_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    pe: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    pb: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)


class IndexMemberModel(Base):
    __tablename__ = "index_members"
    __table_args__ = (
        UniqueConstraint("code", "symbol_id", name="uq_index_members_code_symbol"),
        Index("ix_index_members_symbol", "symbol_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(
        String(64), ForeignKey("market_indices.code", ondelete="CASCADE"), nullable=False
    )
    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False
    )
    asof: Mapped[date] = mapped_column(Date, nullable=False)


class SmartDealModel(Base):
    __tablename__ = "smart_deals"
    __table_args__ = (
        UniqueConstraint(
            "trade_date",
            "kind",
            "symbol",
            "client_name",
            "side",
            "qty",
            "price",
            name="uq_smart_deals_row",
        ),
        Index("ix_smart_deals_date_kind", "trade_date", "kind"),
        Index("ix_smart_deals_symbol_date", "symbol", "trade_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    trade_date: Mapped[date] = mapped_column(Date, nullable=False)
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    symbol_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="SET NULL"), nullable=True
    )
    client_name: Mapped[str] = mapped_column(String(256), nullable=False)
    side: Mapped[str] = mapped_column(String(8), nullable=False)
    qty: Mapped[int] = mapped_column(BigInteger, nullable=False)
    price: Mapped[float] = mapped_column(Numeric(14, 4), nullable=False)
    value_cr: Mapped[float] = mapped_column(Numeric(18, 4), nullable=False)
    hft: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)


class CorpDocumentModel(Base):
    __tablename__ = "corp_documents"
    __table_args__ = (
        UniqueConstraint("nse_url", name="uq_corp_documents_nse_url"),
        Index("ix_corp_documents_symbol", "symbol"),
        Index("ix_corp_documents_broadcast", "broadcast_at"),
        Index("ix_corp_documents_kind", "kind"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    symbol_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="SET NULL"), nullable=True
    )
    broadcast_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    nse_url: Mapped[str] = mapped_column(Text, nullable=False)
    join_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    seq_id: Mapped[str | None] = mapped_column(String(32), nullable=True)


class FiiDailyModel(Base):
    __tablename__ = "fii_daily"

    trade_date: Mapped[date] = mapped_column(Date, primary_key=True)
    fii_buy_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    fii_sell_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    fii_net_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    dii_buy_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    dii_sell_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    dii_net_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    provisional: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="nse")


class SyncRunModel(Base):
    __tablename__ = "sync_runs"
    __table_args__ = (Index("ix_sync_runs_type_status", "job_type", "status"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    job_type: Mapped[str] = mapped_column(String(32), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="pending")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    records_processed: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
