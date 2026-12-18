# Service Operations — Morning Brief

A full-stack operations dashboard designed for an engineering/operations lead who has 10 minutes each morning to review 30 days of usage, reliability, latency, and spend across 8 services.

## Run with One Command

```bash
npm install
npm start
```

Then open **http://localhost:3000** (or set `PORT=4000 npm start`).

To run the data-hygiene and API tests:

```bash
npm test
```

For hot-reloading frontend + API development:

```bash
npm run dev
```

## What It Shows

- **Automated Morning Triage**: Flags `search` as actively degrading (error rate jumped >4x from `0.63%` baseline to `2.70%` recent 7d, peaking at `3.59%`, and p95 latency climbed from `239ms` to `1,059ms`, peaking at `1,389ms`) and notes `reports` has chronically high baseline latency (`~960ms`).
- **Actionable KPIs**: Error Rate & failed count, Mean p95 Latency (with valid sample count), Total Spend & Cost per 1k requests, and Traffic Volume.
- **Interactive Filtering**: Filter by service (dropdown or quick-focus pills), inclusive date range (`From` / `To` + `30d` / `14d` / `7d` presets), and free-text search across service, region, and date.
- **Trend Charts & Sortable Scorecard**: Daily Error Rate and p95 Latency SVG charts with hover inspection, plus a sortable per-service scorecard comparing baseline vs recent 7-day trends.
- **Data Quality Report**: Transparently audits every rough edge cleaned by the API.

## Rough Edges Found in `service-usage.json` & How They Are Handled

1. **Exact duplicate row (`2026-10-12`, `payments-api`)**: Appears twice with identical metrics (`92,895` requests, `$92.04`). Deduplicated on `(date, service)` so traffic and spend are not double-counted.
2. **Negative cost (`2026-10-09`, `search`, `cost_usd: -130.28`)**: Converted to `null` and excluded from spend totals (rather than silently flipping the sign or letting it subtract `$130.28` from real spend), while keeping valid traffic/error/latency metrics.
3. **Null `p95_ms` (`2026-10-05 media-resize`, `2026-10-15 auth-api`)**: Preserved as `null` instead of coercing to `0`, and excluded from latency mean denominators so averages are not artificially lowered.
4. **Casing mismatch + conflicting `(date, service)` collision (`2026-10-19`, `"Payments-API"`)**: Normalized casing to lowercase and detected that `2026-10-19` already has a normal `payments-api` row (`95,398` req, `183ms` p95) while `web-gateway` is missing on that date (and `"Payments-API"` has `588,035` req, `46ms` p95, matching `web-gateway`'s exact profile). Rather than silently overwriting or summing into `payments-api`, the conflicting row is quarantined and surfaced in the Data Quality panel.
5. **Out-of-order records (`2026-10-25 ledger` appearing after `2026-10-26` rows)**: Sorted chronologically by `(date, service)` so time-series charts and baseline-vs-recent comparisons are accurate.

## What I Would Change With More Time

- Persist ingested daily usage in SQLite/Postgres with an explicit ingestion quarantine table so operators can manually re-assign mislabeled rows like `2026-10-19 Payments-API -> web-gateway` through the UI instead of only quarantining them.
