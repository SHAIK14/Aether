# v3 RS baseline (pre chart-series polish)

Snapshot of stock **Relative performance** panel before `--series-*` tokens.

| File | Purpose |
|------|---------|
| `RsLinePanel.baseline.tsx` | Pre-polish panel (lime + muted strokes) |
| `globals-chart-tokens.baseline.css` | Notes on old stroke rules |

**Revert:** copy panel back into `client/app/stock/[symbol]/page.tsx`, remove `--series-*` from `globals.css`.

See also: `docs/UI_V3.md` §2 chart series rule.
