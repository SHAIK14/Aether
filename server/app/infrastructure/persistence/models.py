import uuid
from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    SmallInteger,
    PrimaryKeyConstraint,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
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
    listed_on: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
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
    issued_shares: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    nse_mcap_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    mcap_divergence_pct: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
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
    held_insiders_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    held_institutions_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    is_fno: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    symbol: Mapped[SymbolModel] = relationship(back_populates="meta")


class DailyPriceModel(Base):
    __tablename__ = "daily_prices"
    __table_args__ = (
        PrimaryKeyConstraint("trading_date", "symbol_id", name="uq_daily_prices_date_symbol"),
        Index("ix_daily_prices_date_change", "trading_date", "change_pct"),
        Index("ix_daily_prices_symbol_date", "symbol_id", "trading_date"),
    )

    trading_date: Mapped[date] = mapped_column(Date, nullable=False)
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
    adj_factor: Mapped[float] = mapped_column(Numeric(18, 10), nullable=False, default=1)
    delivery_qty: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    delivery_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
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
    sma_150: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    sma_200: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    # IBD-style: sum(volume on up-days) / sum(volume on down-days), trailing 50 sessions.
    # >1.0 = net buying pressure, <1.0 = net selling. Real, mechanically-exact, not a proxy.
    updown_vol_ratio_50: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    # Pattern-detection signals, all derived from the same daily_prices series
    # already loaded for RS/MA -- see daily_metrics_service.py for definitions
    # and sourcing (Kacher & Morales for pocket_pivot/buyable_gap_up, our own
    # transparent formulas for the rest).
    atr14: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    no_demand: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    no_supply: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    pocket_pivot: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    buyable_gap_up: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    bb_width_pct: Mapped[float | None] = mapped_column(Numeric(10, 4), nullable=True)
    bb_squeeze: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    # Weinstein Stage 2 + Minervini VCP + O'Neil base-breakout signals -- see
    # daily_metrics_service.py (_sma_rising/_vcp_contractions/_stage2_transition)
    # for the exact, disclosed detection logic.
    sma150_rising: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    vcp_contractions: Mapped[int | None] = mapped_column(Integer, nullable=True)
    vcp_ready: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    stage2_breakout_recent: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    stage2_days_since: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # Early-leader + fuel reads -- see daily_metrics_service.py / fuel.py.
    # rs_1m: 1-99 percentile of the 21-session return (short-term RS).
    # rs_chg_1m: rs_rating today minus rs_rating 21 sessions ago.
    # rs_line_high: stock / Nifty 500 ratio at a 252-session high.
    # rs_line_leads: that, while price is still below its own 252-session high.
    # ext_atr: (close - SMA50) / ATR14 -- how stretched the move is.
    # bursts_3m / days_since_burst: +4% days on rising volume, last 63 sessions.
    # run_pct: % above the lowest low of the last 63 sessions.
    # down_capture: mean stock return / mean Nifty 500 return on index down-days.
    rs_1m: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    rs_chg_1m: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    rs_line_high: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    rs_line_leads: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    ext_atr: Mapped[float | None] = mapped_column(Numeric(8, 2), nullable=True)
    bursts_3m: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    days_since_burst: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    run_pct: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    down_capture: Mapped[float | None] = mapped_column(Numeric(8, 2), nullable=True)
    peer_rank: Mapped[int | None] = mapped_column(Integer, nullable=True)
    peer_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    close: Mapped[float | None] = mapped_column(Numeric(14, 4), nullable=True)
    acc_dis: Mapped[str | None] = mapped_column(String(1), nullable=True)
    acc_dis_ratio: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class StockEventModel(Base):
    """Sparse price-event history derived from daily_prices (stock_events_service.py).

    kind: burst_up | burst_dn | gap_up | high_52w. Filing, insider, deal and
    corporate-action events stay in their own tables and are merged at read time.
    """

    __tablename__ = "stock_events"
    __table_args__ = (
        PrimaryKeyConstraint("symbol_id", "event_date", "kind", name="pk_stock_events"),
        Index("ix_stock_events_date_kind", "event_date", "kind"),
    )

    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False
    )
    event_date: Mapped[date] = mapped_column(Date, nullable=False)
    kind: Mapped[str] = mapped_column(String(12), nullable=False)
    value: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)


class ShariahScreenModel(Base):
    """One Shariah verdict per stock (shariah_screen_service.py). Status values:
    compliant | non_compliant | doubtful (ambiguous business or missing inputs)."""

    __tablename__ = "shariah_screen"

    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), primary_key=True
    )
    period_end: Mapped[date | None] = mapped_column(Date, nullable=True)
    business_status: Mapped[str] = mapped_column(String(16), nullable=False)
    business_reason: Mapped[str | None] = mapped_column(String(160), nullable=True)
    tasis_status: Mapped[str] = mapped_column(String(16), nullable=False)
    aaoifi_status: Mapped[str] = mapped_column(String(16), nullable=False)
    debt_to_assets_pct: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    interest_income_pct: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    tasis_interest_pct: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    liquid_to_assets_pct: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    debt_to_mcap_pct: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    cash_inv_to_mcap_pct: Mapped[float | None] = mapped_column(Numeric(10, 2), nullable=True)
    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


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
    # Shariah financial-screen inputs (Yahoo statements; see shariah.py).
    receivables_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    interest_income_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
    st_investments_cr: Mapped[float | None] = mapped_column(Numeric(18, 2), nullable=True)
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


class CorpActionModel(Base):
    __tablename__ = "corp_actions"
    __table_args__ = (
        UniqueConstraint("symbol", "ex_date", "kind", "raw_subject", name="uq_corp_actions_row"),
        Index("ix_corp_actions_symbol_ex", "symbol", "ex_date"),
        Index("ix_corp_actions_ex", "ex_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    symbol_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="SET NULL"), nullable=True
    )
    ex_date: Mapped[date] = mapped_column(Date, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    ratio_num: Mapped[float | None] = mapped_column(Numeric(18, 6), nullable=True)
    ratio_den: Mapped[float | None] = mapped_column(Numeric(18, 6), nullable=True)
    face_from: Mapped[float | None] = mapped_column(Numeric(18, 6), nullable=True)
    face_to: Mapped[float | None] = mapped_column(Numeric(18, 6), nullable=True)
    cash_amount: Mapped[float | None] = mapped_column(Numeric(18, 6), nullable=True)
    issue_price: Mapped[float | None] = mapped_column(Numeric(18, 6), nullable=True)
    price_factor: Mapped[float] = mapped_column(Numeric(18, 10), nullable=False)
    raw_subject: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str] = mapped_column(String(32), nullable=False, default="tej")


class FnoDailyModel(Base):
    __tablename__ = "fno_daily"
    __table_args__ = (
        UniqueConstraint("trade_date", "symbol", name="uq_fno_daily_date_symbol"),
        Index("ix_fno_daily_symbol_date", "symbol", "trade_date"),
    )

    trade_date: Mapped[date] = mapped_column(Date, primary_key=True)
    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), primary_key=True
    )
    symbol: Mapped[str] = mapped_column(String(32), nullable=False)
    futures_oi: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    options_oi: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    total_oi: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    futures_oi_chg: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    options_oi_chg: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    call_oi: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    put_oi: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    in_ban: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # % of near+next-month futures OI already in the next-month contract, and
    # the max-pain strike/expiry for the nearest options expiry -- both
    # derived from the same UDiFF bhavcopy row already fetched for OI, see
    # fno.py's _rollover_pct/_max_pain.
    rollover_pct: Mapped[float | None] = mapped_column(Numeric(6, 2), nullable=True)
    max_pain_strike: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    max_pain_expiry: Mapped[date | None] = mapped_column(Date, nullable=True)


class ShareholdingPeriodModel(Base):
    """NSE Shareholding Pattern (SHP), historized per quarter — not overwritten."""

    __tablename__ = "shareholding_period"
    __table_args__ = (
        UniqueConstraint("symbol_id", "period_end", name="uq_shp_symbol_period"),
        Index("ix_shp_symbol_period", "symbol_id", "period_end"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False
    )
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    broadcast_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # All *_pct fields are 0-100 (percent), matching delivery_pct / held_insiders_pct convention.
    promoter_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    promoter_pledge_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    fii_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    dii_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    public_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    non_institutions_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    # Distinct entity counts, straight from the filing's own NumberOfShareholders
    # fact per institutional sub-category -- not derived/estimated. See
    # shp_xbrl.py's holder_count() for the aggregate-vs-sum-of-components logic.
    fii_holder_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    dii_holder_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    xbrl_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class BoardMeetingModel(Base):
    """NSE 'Board Meeting Intimation' — real, official forward-looking results
    dates a company itself announced (not predicted/inferred). Refreshed on
    every poll; re-fetching a forward window keeps reschedules current."""

    __tablename__ = "board_meetings"
    __table_args__ = (
        UniqueConstraint("symbol_id", "meeting_date", name="uq_board_meeting_symbol_date"),
        Index("ix_board_meeting_date", "meeting_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False
    )
    meeting_date: Mapped[date] = mapped_column(Date, nullable=False)
    purpose: Mapped[str] = mapped_column(String(256), nullable=False)
    announced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attachment_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class InsiderTradeModel(Base):
    """SEBI PIT Regulation 7 disclosures (promoter/insider share transactions)
    -- official NSE `corporates-pit` feed, not a derived/predicted signal.
    `nse_disclosure_id` (NSE's own `did`) is the natural key; rows are
    immutable filings so this is insert-only (upsert only guards re-polling
    the same window twice), unlike SHP's per-period historization."""

    __tablename__ = "insider_trades"
    __table_args__ = (
        UniqueConstraint("nse_disclosure_id", name="uq_insider_trade_disclosure_id"),
        Index("ix_insider_trade_symbol_date", "symbol_id", "intimation_date"),
        Index("ix_insider_trade_date", "intimation_date"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    symbol_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("symbols.id", ondelete="CASCADE"), nullable=False
    )
    nse_disclosure_id: Mapped[str] = mapped_column(String(32), nullable=False)
    acquirer_name: Mapped[str] = mapped_column(String(256), nullable=False)
    person_category: Mapped[str | None] = mapped_column(String(64), nullable=True)
    transaction_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    acq_mode: Mapped[str | None] = mapped_column(String(64), nullable=True)
    security_type: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # NSE's `buyQuantity`/`buyValue`/`sellquantity`/`sellValue` fields are
    # always 0 on this feed for Reg 7(2) rows -- the real transaction size is
    # `secAcq`/`secVal` (quantity/value of the disclosed transaction,
    # direction given by `transaction_type`), verified against live NSE data.
    security_quantity: Mapped[float | None] = mapped_column(Numeric(20, 2), nullable=True)
    security_value: Mapped[float | None] = mapped_column(Numeric(20, 2), nullable=True)
    before_shares_no: Mapped[float | None] = mapped_column(Numeric(20, 2), nullable=True)
    before_shares_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    after_shares_no: Mapped[float | None] = mapped_column(Numeric(20, 2), nullable=True)
    after_shares_pct: Mapped[float | None] = mapped_column(Numeric(8, 4), nullable=True)
    intimation_date: Mapped[date] = mapped_column(Date, nullable=False)
    filed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    xbrl_url: Mapped[str | None] = mapped_column(String(500), nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SectorIndexModel(Base):
    """Equal-weight synthetic index per NSE Sector (~22) or Screener industry
    (~58), from taxonomy.py, one row per trading day. Cap-segment benchmarks
    (Nifty 50/500/Midcap150/Smallcap250, same computation) stored under
    level='benchmark' so they're methodologically consistent with the sector
    legs, not a different official index series -- lets Sector Rotation
    (RS-Ratio/RS-Momentum) compare apples to apples over years of history
    instead of index_prices' ~1 month.

    `level` is part of the primary key (not just `sector`+`trading_date`)
    because real name collisions exist between the NSE-sector and
    Screener-industry taxonomies (e.g. "Construction", "Power" appear at
    both levels) -- see migration 015."""

    __tablename__ = "sector_index_daily"
    __table_args__ = (
        Index("ix_sector_index_level_date", "level", "trading_date"),
    )

    level: Mapped[str] = mapped_column(String(16), primary_key=True, default="sector")
    sector: Mapped[str] = mapped_column(String(128), primary_key=True)
    trading_date: Mapped[date] = mapped_column(Date, primary_key=True)
    index_value: Mapped[float] = mapped_column(Numeric(18, 6), nullable=False)
    member_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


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


class ApiKeyModel(Base):
    """External/MCP API access -- separate from Clerk (dashboard login).
    We store only a SHA-256 hash of the key, never the raw value; the raw
    key is shown to the owner exactly once, at creation time."""

    __tablename__ = "api_keys"
    __table_args__ = (Index("ix_api_keys_owner", "owner_user_id"),)

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    key_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    key_prefix: Mapped[str] = mapped_column(String(12), nullable=False)  # shown in UI to tell keys apart
    owner_user_id: Mapped[str] = mapped_column(String(64), nullable=False)  # Clerk user id
    label: Mapped[str] = mapped_column(String(128), nullable=False)
    scopes: Mapped[str] = mapped_column(String(256), nullable=False, default="read")  # csv
    rate_limit_per_minute: Mapped[int] = mapped_column(Integer, nullable=False, default=60)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class UserStoreModel(Base):
    """Per-user JSON values for the chart workspace (migration 034)."""

    __tablename__ = "user_store"

    user_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    value: Mapped[object] = mapped_column(JSONB, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class OptionChainModel(Base):
    """Per-strike option rows from the F&O bhavcopy, nearest two expiries (migration 035)."""

    __tablename__ = "option_chain"

    trade_date: Mapped[date] = mapped_column(Date, primary_key=True)
    symbol: Mapped[str] = mapped_column(String(32), primary_key=True)
    expiry: Mapped[date] = mapped_column(Date, primary_key=True)
    strike: Mapped[float] = mapped_column(Numeric(12, 2), primary_key=True)
    opt: Mapped[str] = mapped_column(String(2), primary_key=True)
    close: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    settle: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    oi: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    oi_chg: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    volume: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    underlying: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    lot: Mapped[int | None] = mapped_column(Integer, nullable=True)
    iv: Mapped[float | None] = mapped_column(Float, nullable=True)
    delta: Mapped[float | None] = mapped_column(Float, nullable=True)
    gamma: Mapped[float | None] = mapped_column(Float, nullable=True)


class OptionDailyModel(Base):
    """One row per underlying per day: ATM IV, straddle, walls, gamma (migration 035)."""

    __tablename__ = "option_daily"

    trade_date: Mapped[date] = mapped_column(Date, primary_key=True)
    symbol: Mapped[str] = mapped_column(String(32), primary_key=True)
    spot: Mapped[float | None] = mapped_column(Numeric(14, 2), nullable=True)
    expiry: Mapped[date | None] = mapped_column(Date, nullable=True)
    dte: Mapped[int | None] = mapped_column(Integer, nullable=True)
    atm_strike: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    atm_iv: Mapped[float | None] = mapped_column(Float, nullable=True)
    straddle: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    call_wall: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    put_wall: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    gamma_strike: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
    net_gex_cr: Mapped[float | None] = mapped_column(Float, nullable=True)
    pcr: Mapped[float | None] = mapped_column(Float, nullable=True)
    max_pain: Mapped[float | None] = mapped_column(Numeric(12, 2), nullable=True)
