"""Starter scans and explorations, written in AetherScript. Users copy and edit them."""

from __future__ import annotations

LIBRARY: list[dict] = [
    {
        "id": "orderwin",
        "group": "Catalysts",
        "name": "Order win in the last 10 days, still in an uptrend",
        "code": """study("Order win + uptrend")
// event() reads the news engine: a story of that kind on the bar it moved the price
scan(within(event("order_win"), 10) and close > ema(close, 50))
column(barssince(event("order_win") > 0), "Days since order")
column(roc(close, 20), "1M %")
""",
    },
    {
        "id": "goodnews",
        "group": "Catalysts",
        "name": "Good news and a breakout on the same week",
        "code": """study("Good news + breakout")
scan(within(event("good"), 5) and close > highest(high, 20)[1])
column(story_priority(), "Story priority today")
column(volume / sma(volume, 50), "Volume ×")
""",
    },
    {
        "id": "breakout52",
        "group": "Breakouts",
        "name": "52-week high breakout on volume",
        "code": """study("52-week breakout on volume")
hi = highest(high, 252)
scan(close > hi[1] and volume > sma(volume, 50) * 1.5)
column(volume / sma(volume, 50), "Volume ×")
column(roc(close, 63), "3M %")
""",
    },
    {
        "id": "weeklybreak",
        "group": "Breakouts",
        "name": "Weekly breakout (10-week high)",
        "code": """study("Weekly 10-week high breakout")
wkhi = security("W", highest(high, 10))
scan(close > wkhi and close[1] <= wkhi)
column(close / wkhi * 100 - 100, "Above %")
""",
    },
    {
        "id": "gapup",
        "group": "Breakouts",
        "name": "Gap up 3% on heavy volume",
        "code": """study("Gap up on volume")
scan(open > high[1] * 1.03 and close > open and volume > sma(volume, 50) * 2)
column((open / close[1] - 1) * 100, "Gap %")
column(volume / sma(volume, 50), "Volume ×")
""",
    },
    {
        "id": "trend",
        "group": "Trend",
        "name": "Trend template (stage 2)",
        "code": """study("Trend template")
s50 = sma(close, 50)
s150 = sma(close, 150)
s200 = sma(close, 200)
hi = highest(high, 252)
lo = lowest(low, 252)
scan(close > s50 and s50 > s150 and s150 > s200 and s200 > s200[20] and close > lo * 1.3 and close > hi * 0.75)
column((close / hi - 1) * 100, "From 52w high %")
column(roc(close, 126), "6M %")
""",
    },
    {
        "id": "emacross",
        "group": "Trend",
        "name": "20 EMA crosses above 50 EMA",
        "code": """study("EMA 20/50 cross")
scan(crossover(ema(close, 20), ema(close, 50)))
column(rsi(close, 14), "RSI")
""",
    },
    {
        "id": "pullback",
        "group": "Trend",
        "name": "Pullback to 20 EMA in an uptrend",
        "code": """study("Pullback to 20 EMA")
e20 = ema(close, 20)
up = close > sma(close, 200) and ema(close, 50) > sma(close, 200)
scan(up and low <= e20 * 1.01 and close > e20 and volume < sma(volume, 50))
column((close / e20 - 1) * 100, "Above 20 EMA %")
""",
    },
    {
        "id": "rsibounce",
        "group": "Momentum",
        "name": "RSI back above 40 above the 200-day",
        "code": """study("RSI bounce in an uptrend")
r = rsi(close, 14)
scan(close > sma(close, 200) and crossover(r, 40))
column(r, "RSI")
""",
    },
    {
        "id": "pocketpivot",
        "group": "Volume",
        "name": "Pocket pivot",
        "code": """study("Pocket pivot")
downvol = close < close[1] ? volume : 0
scan(close > close[1] and volume > highest(downvol, 10)[1] and close > sma(close, 50))
column(volume / sma(volume, 50), "Volume ×")
""",
    },
    {
        "id": "dryup",
        "group": "Volume",
        "name": "Volume dry-up near the 50-day",
        "code": """study("Volume dry-up")
s50 = sma(close, 50)
scan(close > s50 and abs(close / s50 - 1) < 0.03 and volume < sma(volume, 50) * 0.5 and s50 > s50[10])
column(volume / sma(volume, 50), "Volume ×")
""",
    },
    {
        "id": "nr7",
        "group": "Volatility",
        "name": "NR7 (narrowest range in 7 days)",
        "code": """study("NR7")
rng = high - low
scan(rng == lowest(rng, 7) and close > sma(close, 50))
column(rng / close * 100, "Range %")
""",
    },
    {
        "id": "squeeze",
        "group": "Volatility",
        "name": "Bollinger squeeze (6-month tightest)",
        "code": """study("Bollinger squeeze")
width = stdev(close, 20) * 4 / sma(close, 20)
scan(width <= lowest(width, 125) * 1.05 and close > sma(close, 200))
column(width * 100, "Band width %")
""",
    },
    {
        "id": "momentum",
        "group": "Explorations",
        "name": "Momentum table (every stock)",
        "code": """study("Momentum table")
column(roc(close, 21), "1M %")
column(roc(close, 63), "3M %")
column(roc(close, 126), "6M %")
column(rsi(close, 14), "RSI")
column((close / sma(close, 200) - 1) * 100, "vs 200-day %")
""",
    },
    {
        "id": "volatility",
        "group": "Explorations",
        "name": "Volatility and liquidity table",
        "code": """study("Volatility table")
column(atr(14) / close * 100, "ATR %")
column(stdev(change(close) / close[1], 20) * 100 * sqrt(252), "Volatility % (yr)")
column(sma(close * volume, 20) / 10000000, "Turnover ₹ Cr")
""",
    },
]
