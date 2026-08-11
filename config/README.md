# Sector / industry map

**Sources**
- **Symbol → mid/basic:** Screener.in exports (Chrome extension)
- **Parents (macro / NSE sector):** NSE Indices Industry Classification (July 2023 PDF)

**Refresh symbols:** weekly — `python server/scripts/refresh_sectors.py`

## Hierarchy

```
Macro Economic Sector (12)
  → NSE Sector (~22)           ← Explore default ?view=nse · Map donut
    → Industry (~58)           ← Screener column "sector" · ?view=screener
      → Basic Industry (~180+) ← Screener column "industry"
```

Screener did not invent this tree — names match the official NSE Indices structure. Chartink’s ~21-sector maze is the same tree at the **NSE Sector** zoom level.

## Files

| Path | Purpose |
|------|---------|
| `sector_map.csv` | Generated: `symbol,sector,industry,source,updated_at` |
| `nse_taxonomy.csv` | Rollup: macro → sector → industry → basic (+ codes) |
| `../data/raw/screener/sectors.xlsx` | Screener sector export |
| `../data/raw/screener/industries.xlsx` | Screener industry export |

## Screener CSV (`sector_map.csv`)

```
symbol,sector,industry,source,updated_at
RELIANCE,Petroleum Products,Refineries & Marketing,screener,2026-08-10
TCS,IT - Software,Computers - Software & Consulting,screener,2026-08-10
```

| Column | Means in NSE terms |
|--------|--------------------|
| `sector` | Industry (~58) |
| `industry` | Basic Industry |

## NSE taxonomy CSV (`nse_taxonomy.csv`)

```
mes_code,macro_economic_sector,sect_code,sector,ind_code,industry,basic_ind_code,basic_industry
```

- `industry` ↔ Screener `sector`
- `basic_industry` ↔ Screener `industry`
- Loader: `server/app/infrastructure/nse/taxonomy.py`

## Refresh workflow

1. Open [screener.in/market/](https://www.screener.in/market/)
2. Export with **Stock Scraper & Export** (or equivalent)
3. Save as `data/raw/screener/sectors.xlsx` and `industries.xlsx`
4. From `server/`:

```bash
source .venv/bin/activate
python scripts/refresh_sectors.py
```

Writes `symbol_meta` + `config/sector_map.csv`. Does **not** regenerate `nse_taxonomy.csv` (that file is curated from the NSE PDF).

## UI / API

| Surface | How |
|---------|-----|
| Explore `/` | Toggle **NSE · 22** / **Fine · 58** |
| Map `/map` | Donut + readable sector list + industry chips |
| `GET /api/v1/explore/sectors?view=nse\|screener` | Sector summaries |
| `GET /api/v1/explore/industries?sector=…&view=…` | Industries (query params — safe for `/` in names) |
| `GET /api/v1/explore/stocks?sector=…&industry=…&view=…` | Stocks |
| `GET /api/v1/explore/taxonomy` | Full nested tree for Map |

**Note:** `nse_taxonomy.csv` is for personal/dev mapping from NSE Indices Ltd. material. Commercial redistribution may require their consent (`indices@nse.co.in`).
