import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {
  buildDashboardSummary,
  cleanUsageRecords,
  filterRecords,
  loadCleanedDataset,
} from '../server/usageData.js';
import { createApp } from '../server/index.js';
import healthHandler from '../api/health.js';
import usageHandler from '../api/usage.js';

test('cleanUsageRecords deduplicates exact rows, handles negative cost, preserves null p95, quarantines collisions, and sorts chronologically', () => {
  const raw = [
    { date: '2026-10-03', service: 'auth-api', region: 'ap-south-1', requests: 1000, errors: 10, p95_ms: 80, cost_usd: 5.0 },
    { date: '2026-10-01', service: 'payments-api', region: 'ap-south-1', requests: 2000, errors: 20, p95_ms: null, cost_usd: -12.5 },
    { date: '2026-10-01', service: 'payments-api', region: 'ap-south-1', requests: 2000, errors: 20, p95_ms: null, cost_usd: -12.5 },
    { date: '2026-10-02', service: 'payments-api', region: 'ap-south-1', requests: 2500, errors: 25, p95_ms: 170, cost_usd: 15.0 },
    { date: '2026-10-02', service: 'Payments-API', region: 'ap-south-1', requests: 500000, errors: 500, p95_ms: 45, cost_usd: 140.0 },
  ];

  const result = cleanUsageRecords(raw);

  assert.equal(result.records.length, 3);
  assert.equal(result.quarantined.length, 1);
  assert.deepEqual(
    result.records.map((r) => `${r.date}:${r.service}`),
    ['2026-10-01:payments-api', '2026-10-02:payments-api', '2026-10-03:auth-api']
  );

  // Negative cost becomes null and is excluded from cost totals; null p95 stays null
  const oct1 = result.records[0];
  assert.equal(oct1.cost_usd, null);
  assert.equal(oct1.p95_ms, null);

  // Collision did not overwrite 2026-10-02 payments-api
  const oct2 = result.records[1];
  assert.equal(oct2.requests, 2500);

  const summary = buildDashboardSummary(result.records, result.records);
  // Avg p95 across non-null samples (170, 80) = 125 (not dragged down by null->0)
  assert.equal(summary.kpis.avgP95Ms, 125);
  assert.equal(summary.kpis.p95SampleCount, 2);
  assert.equal(summary.kpis.p95MissingCount, 1);
  // Total cost across valid costs (15 + 5) = 20 (negative -12.5 excluded)
  assert.equal(summary.kpis.totalCostUsd, 20);
  assert.equal(summary.kpis.costMissingCount, 1);
});

test('filterRecords filters by service, inclusive date range, and search query', () => {
  const records = [
    { date: '2026-10-01', service: 'search', region: 'ap-southeast-1', requests: 100, errors: 1, p95_ms: 200, cost_usd: 10 },
    { date: '2026-10-05', service: 'search', region: 'ap-southeast-1', requests: 100, errors: 5, p95_ms: 400, cost_usd: 12 },
    { date: '2026-10-05', service: 'reports', region: 'eu-west-1', requests: 50, errors: 1, p95_ms: 900, cost_usd: 8 },
  ];

  assert.equal(filterRecords(records, { service: 'search' }).length, 2);
  assert.equal(filterRecords(records, { from: '2026-10-02', to: '2026-10-05' }).length, 2);
  assert.equal(filterRecords(records, { search: 'eu-west' }).length, 1);
  assert.equal(filterRecords(records, { service: 'search', from: '2026-10-05' }).length, 1);
});

test('real dataset cleaning and automated degradation detection flags search', () => {
  const datasetPath = path.resolve(process.cwd(), 'data', 'service-usage.json');
  const cleaned = loadCleanedDataset(datasetPath);

  assert.equal(cleaned.stats.rawCount, 241);
  assert.equal(cleaned.stats.cleanCount, 239);
  assert.equal(cleaned.stats.quarantinedCount, 1);

  const summary = buildDashboardSummary(cleaned.records, cleaned.records);
  assert.equal(summary.meta.services.length, 8);
  assert.equal(summary.meta.minDate, '2026-10-01');
  assert.equal(summary.meta.maxDate, '2026-10-30');

  const searchAlert = summary.alerts.find((a) => a.service === 'search');
  assert.ok(searchAlert, 'Expected search degradation alert to be detected');
  assert.equal(searchAlert.severity, 'critical');
});

test('GET /api/usage serves filtered KPIs, daily series, and quality audit over HTTP', async () => {
  const app = createApp({
    datasetPath: path.resolve(process.cwd(), 'data', 'service-usage.json'),
  });

  const server = app.listen(0);
  const { port } = server.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/usage?service=search&from=2026-10-20&to=2026-10-30`);
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(body.records.length, 11);
    assert.equal(body.serviceSummaries.length, 1);
    assert.equal(body.serviceSummaries[0].service, 'search');
    assert.ok(body.kpis.errorRatePct > 1.5);
    assert.ok(body.dataQuality.issues.length >= 5);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Vercel serverless handlers /api/health and /api/usage return 200 and filtered payload', () => {
  const createMockRes = () => {
    const out = { statusCode: 0, body: null };
    return {
      out,
      status(code) {
        out.statusCode = code;
        return this;
      },
      json(payload) {
        out.body = payload;
        return this;
      },
    };
  };

  const healthRes = createMockRes();
  healthHandler({}, healthRes);
  assert.equal(healthRes.out.statusCode, 200);
  assert.deepEqual(healthRes.out.body, { ok: true, records: 239 });

  const usageRes = createMockRes();
  usageHandler({ query: { service: 'search', from: '2026-10-25', to: '2026-10-30' } }, usageRes);
  assert.equal(usageRes.out.statusCode, 200);
  assert.equal(usageRes.out.body.records.length, 6);
  assert.equal(usageRes.out.body.serviceSummaries[0].service, 'search');
});
