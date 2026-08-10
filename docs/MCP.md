# MCP Setup

## Your global config

File: `~/.cursor/mcp.json`

```json
{
  "mcpServers": {
    "dhan": {
      "url": "https://mcp.dhan.co/mcp"
    },
    "kite": {
      "url": "https://mcp.kite.trade/mcp"
    }
  }
}
```

**Keep both.** Do not remove Dhan when adding Kite.

## Important: Connected ≠ Logged in

| Server | "Connected" means | Auth |
|--------|-------------------|------|
| Dhan | Tools visible | Browser login via `login` tool |
| Kite | Tools visible | Browser login via `login` tool |

Editing `mcp.json` **reloads MCP** → sessions reset → **re-login required**. Normal, not a bug.

## Login now (do both in browser)

### Kite (Zerodha) — prices + historical for v1

1. In Agent chat ask: *"Call Kite login tool"*
2. Open the authorize URL in browser
3. Complete Zerodha login + 2FA
4. Verify: *"Call get_profile on Kite"*

**Tools we need for v1:**
- `search_instruments` — symbol lookup
- `get_ohlc` / `get_quotes` — live snapshot
- `get_historical_data` — EOD candles

**Kite does NOT provide:** full-market sector/industry map for all NSE stocks.

### Dhan — trading + optional data

1. In Agent chat ask: *"Call Dhan login tool"*
2. Open consent URL → login + 2FA
3. Verify: *"Search RELIANCE on Dhan"*

**Two separate products:**
- **Trading APIs** — free (orders, portfolio)
- **Data APIs** — ~₹499/mo (historical OHLC, live quotes)

If historical calls return `DH-902`, activate Data plan at [web.dhan.co](https://web.dhan.co) → Profile → DhanHQ APIs.

## Duplicate Kite servers?

Cursor may show:
- `kite` (from your mcp.json → mcp.kite.trade)
- `user-kite` (Cursor/Kite plugin)

Use **one** for this project. Prefer `kite` at `mcp.kite.trade/mcp`.

## If MCP gets stuck after config change

1. Cursor → Settings → MCP
2. Toggle **Dhan** off → on
3. Toggle **Kite** off → on
4. Or restart Cursor
5. View → Output → **MCP** for error logs

## Kite fallback config (if URL mode fails)

```json
"kite": {
  "command": "npx",
  "args": ["-y", "mcp-remote", "https://mcp.kite.trade/mcp"]
}
```

## Dhan Agent Skills (optional, not required for v1)

```bash
npx skills add dhan-oss/dhanhq-skills --skill dhanhq
```

Skills teach the agent *how* to call Dhan — they do **not** replace Data API subscription or sector maps.
