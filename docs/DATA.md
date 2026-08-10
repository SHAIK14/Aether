# Data Model (planned — not built yet)

## Tables

### `symbols`
- symbol, name, isin, series, dhan_security_id, kite_instrument_token

### `symbol_meta` (weekly refresh)
- symbol, sector, industry, source, updated_at

### `daily_prices` (daily refresh)
- date, symbol, open, high, low, close, volume, prev_close, change_pct

## Screens → queries

### 1. Top movers / losers
```sql
SELECT * FROM daily_prices WHERE date = :today
ORDER BY change_pct DESC LIMIT 50   -- gainers
ORDER BY change_pct ASC  LIMIT 50   -- losers
```

### 2. Industry movers (custom threshold)
```sql
SELECT industry, symbol, change_pct
FROM daily_prices p JOIN symbol_meta m USING (symbol)
WHERE date = :today AND ABS(change_pct) >= :threshold
ORDER BY industry, change_pct DESC;
```

### 3. Sector trend
```sql
SELECT sector,
       AVG(change_pct) AS avg_chg,
       COUNT(*) FILTER (WHERE change_pct > 0) AS advancers,
       COUNT(*) FILTER (WHERE change_pct < 0) AS decliners
FROM daily_prices p JOIN symbol_meta m USING (symbol)
WHERE date = :today
GROUP BY sector ORDER BY avg_chg DESC;
```

## What each source covers

| Need | Kite | Dhan Data | TV Screener | EQUITY_L |
|------|------|-----------|-------------|----------|
| OHLC | ✅ | ✅ (paid) | ✅ (screen) | ❌ |
| Universe | via instruments | ✅ | ✅ | ✅ |
| Sector | ❌ | ❌ | ✅ | ❌ |
| Industry | ❌ | ❌ | ✅ | ❌ |
| News | ❌ | ❌ | ❌ | ❌ |
| Earnings | ❌ | ❌ | partial | ❌ |

WiseSheets = US-focused API. Skip for India v1.
