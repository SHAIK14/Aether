# Setup Guide

## 1. Project location

```
~/Documents/Projects/meridian/
├── README.md
├── docs/
├── data/raw/          ← put EQUITY_L.csv here
├── config/            ← sector map exports later
└── .env.example
```

## 2. Copy your stock lists

```bash
cp ~/Downloads/EQUITY_L.csv ~/Documents/Projects/meridian/data/raw/
cp ~/Downloads/sec_list.csv ~/Documents/Projects/meridian/data/raw/   # optional
```

`EQUITY_L.csv` = ~2364 NSE symbols (universe).  
It has **no prices, no sector**.

## 3. Broker MCP auth

See [MCP.md](./MCP.md). Complete Kite + Dhan login before any build.

## 4. Verify data access (run in Agent chat after login)

**Kite:**
- `get_profile` → should return your name
- `get_historical_data` for RELIANCE → should return OHLC rows

**Dhan:**
- `search_agent_tool` for RELIANCE → securityId 2885
- `historical_data_agent_tool` → works only with Data plan

## 5. Sector / industry map (one-time + weekly)

Not from brokers. Options:

1. **TradingView screener** (Python `tradingview-screener`, market=`india`) — sector + industry + change%
2. Zerodha sector pages — ~35 sectors, stock lists
3. Screener.in industries — 188 industries (fundamentals, not live %)

Plan: export once → save as `config/sector_map.csv` → refresh weekly.

## 6. Daily sync (when we build code)

```
After market close (~4:30 PM IST):
  1. Pull today's OHLC for universe (Kite historical)
  2. Upsert into daily_prices table
  3. Recompute movers, industry filters, sector averages
```

Sector map: **weekly**, not daily.

## 7. New listings

Daily diff:
- Compare latest `EQUITY_L.csv` or Dhan master vs DB symbols
- Insert new symbols with sector = Unknown until weekly map refresh

## 8. Open in Cursor

File → Open Folder → `~/Documents/Projects/meridian`

Or tell Agent: *"move to meridian project"*
