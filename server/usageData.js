import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const DEFAULT_DATASET_PATH = fileURLToPath(new URL('../data/service-usage.json', import.meta.url));

/**
 * Clean raw service-usage records and collect an audit trail of rough edges handled.
 * @param {Array<object>} rawRecords
 * @returns {{ records: Array<object>, qualityIssues: Array<object>, quarantined: Array<object>, stats: object }}
 */
export function cleanUsageRecords(rawRecords) {
  if (!Array.isArray(rawRecords)) {
    throw new TypeError('Expected raw usage dataset to be an array');
  }

  const qualityIssues = [];
  const quarantined = [];
  const seenByKey = new Map();
  const cleaned = [];
  let wasOutOfOrder = false;
  let prevDate = '';

  for (let index = 0; index < rawRecords.length; index += 1) {
    const raw = rawRecords[index];
    if (!raw || typeof raw !== 'object') {
      qualityIssues.push({
        type: 'invalid_row',
        severity: 'warning',
        rowIndex: index,
        message: `Skipped non-object record at row ${index + 1}`,
      });
      continue;
    }

    const date = typeof raw.date === 'string' ? raw.date.trim() : '';
    const rawService = typeof raw.service === 'string' ? raw.service.trim() : '';
    const service = rawService.toLowerCase();
    const region = typeof raw.region === 'string' ? raw.region.trim() : 'unknown';

    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !service) {
      qualityIssues.push({
        type: 'invalid_identity',
        severity: 'warning',
        rowIndex: index,
        date,
        service: rawService,
        message: `Skipped record with invalid date or service at row ${index + 1}`,
      });
      continue;
    }

    if (prevDate && date < prevDate) {
      wasOutOfOrder = true;
    }
    prevDate = date;

    if (rawService !== service) {
      qualityIssues.push({
        type: 'casing_mismatch',
        severity: 'warning',
        rowIndex: index,
        date,
        service,
        rawService,
        message: `Normalized service casing "${rawService}" -> "${service}" on ${date}`,
      });
    }

    const requests = Number.isFinite(raw.requests) && raw.requests >= 0 ? raw.requests : 0;
    const errors = Number.isFinite(raw.errors) && raw.errors >= 0 ? raw.errors : 0;

    let p95Ms = null;
    if (raw.p95_ms === null || raw.p95_ms === undefined) {
      qualityIssues.push({
        type: 'missing_latency',
        severity: 'info',
        rowIndex: index,
        date,
        service,
        message: `Missing p95_ms (null) for ${service} on ${date}; kept as null so averages are not skewed`,
      });
    } else if (Number.isFinite(raw.p95_ms) && raw.p95_ms >= 0) {
      p95Ms = raw.p95_ms;
    } else {
      qualityIssues.push({
        type: 'invalid_latency',
        severity: 'warning',
        rowIndex: index,
        date,
        service,
        message: `Invalid p95_ms (${raw.p95_ms}) for ${service} on ${date}; excluded from latency metrics`,
      });
    }

    let costUsd = null;
    if (Number.isFinite(raw.cost_usd) && raw.cost_usd >= 0) {
      costUsd = Number(raw.cost_usd.toFixed(2));
    } else {
      qualityIssues.push({
        type: 'negative_cost',
        severity: 'warning',
        rowIndex: index,
        date,
        service,
        rawValue: raw.cost_usd,
        message: `Invalid negative/non-numeric cost_usd (${raw.cost_usd}) for ${service} on ${date}; excluded from spend totals`,
      });
    }

    const record = {
      date,
      service,
      region,
      requests,
      errors,
      p95_ms: p95Ms,
      cost_usd: costUsd,
    };

    const key = `${date}|${service}`;
    const existing = seenByKey.get(key);

    if (existing) {
      const isExactDuplicate =
        existing.region === record.region &&
        existing.requests === record.requests &&
        existing.errors === record.errors &&
        existing.p95_ms === record.p95_ms &&
        existing.cost_usd === record.cost_usd;

      if (isExactDuplicate) {
        qualityIssues.push({
          type: 'duplicate_removed',
          severity: 'warning',
          rowIndex: index,
          date,
          service,
          message: `Removed exact duplicate row for ${service} on ${date} (${record.requests.toLocaleString()} requests)`,
        });
      } else {
        quarantined.push({ ...record, rawService, rowIndex: index });
        qualityIssues.push({
          type: 'service_collision',
          severity: 'critical',
          rowIndex: index,
          date,
          service,
          rawService,
          message: `Quarantined conflicting "${rawService}" row on ${date} (${record.requests.toLocaleString()} req, ${record.p95_ms ?? '—'}ms p95) because "${service}" already existed on that date (likely mislabeled web-gateway)`,
        });
      }
      continue;
    }

    seenByKey.set(key, record);
    cleaned.push(record);
  }

  cleaned.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));

  if (wasOutOfOrder) {
    qualityIssues.push({
      type: 'out_of_order_sorted',
      severity: 'info',
      message: 'Sorted out-of-order rows chronologically by date and service',
    });
  }

  return {
    records: cleaned,
    quarantined,
    qualityIssues,
    stats: {
      rawCount: rawRecords.length,
      cleanCount: cleaned.length,
      quarantinedCount: quarantined.length,
      issueCount: qualityIssues.length,
    },
  };
}

/**
 * Filter cleaned usage records by service, inclusive date range, and text query.
 * @param {Array<object>} records
 * @param {{ service?: string, from?: string, to?: string, search?: string }} filters
 */
export function filterRecords(records, { service = '', from = '', to = '', search = '' } = {}) {
  const normalizedService = service.trim().toLowerCase();
  const normalizedSearch = search.trim().toLowerCase();
  const fromDate = from.trim();
  const toDate = to.trim();

  return records.filter((row) => {
    if (normalizedService && normalizedService !== 'all' && row.service !== normalizedService) {
      return false;
    }
    if (fromDate && row.date < fromDate) {
      return false;
    }
    if (toDate && row.date > toDate) {
      return false;
    }
    if (normalizedSearch) {
      const haystack = `${row.service} ${row.region} ${row.date}`.toLowerCase();
      if (!haystack.includes(normalizedSearch)) {
        return false;
      }
    }
    return true;
  });
}

function roundTo(value, decimals = 2) {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function computeAggregate(rows) {
  let totalRequests = 0;
  let totalErrors = 0;
  let p95Sum = 0;
  let p95Count = 0;
  let costSum = 0;
  let costCount = 0;

  for (const row of rows) {
    totalRequests += row.requests;
    totalErrors += row.errors;
    if (row.p95_ms !== null) {
      p95Sum += row.p95_ms;
      p95Count += 1;
    }
    if (row.cost_usd !== null) {
      costSum += row.cost_usd;
      costCount += 1;
    }
  }

  const errorRatePct = totalRequests > 0 ? roundTo((totalErrors / totalRequests) * 100, 2) : 0;
  const avgP95Ms = p95Count > 0 ? Math.round(p95Sum / p95Count) : null;
  const totalCostUsd = roundTo(costSum, 2);
  const costPer1kReq = totalRequests > 0 ? roundTo((costSum / totalRequests) * 1000, 3) : 0;

  return {
    rowCount: rows.length,
    totalRequests,
    totalErrors,
    errorRatePct,
    avgP95Ms,
    p95SampleCount: p95Count,
    p95MissingCount: rows.length - p95Count,
    totalCostUsd,
    costSampleCount: costCount,
    costMissingCount: rows.length - costCount,
    costPer1kReq,
  };
}

/**
 * Detect services degrading over time or showing elevated risk/cost anomalies.
 * Compares the recent window (up to last 7 days) against the earlier baseline.
 * @param {Array<object>} serviceSummaries
 */
export function detectAlerts(serviceSummaries) {
  const alerts = [];

  for (const svc of serviceSummaries) {
    const {
      service,
      region,
      errorRatePct,
      avgP95Ms,
      baselineErrorRatePct,
      recentErrorRatePct,
      baselineP95Ms,
      recentP95Ms,
      latestErrorRatePct,
      latestP95Ms,
      errorRateMultiplier,
      p95Multiplier,
      costPer1kReq,
    } = svc;

    const isErrorDegrading =
      baselineErrorRatePct !== null &&
      recentErrorRatePct !== null &&
      recentErrorRatePct >= 1.0 &&
      errorRateMultiplier >= 2.0;

    const isLatencyDegrading =
      baselineP95Ms !== null &&
      recentP95Ms !== null &&
      recentP95Ms >= 400 &&
      p95Multiplier >= 2.0;

    if (isErrorDegrading || isLatencyDegrading) {
      alerts.push({
        id: `degrading-${service}`,
        severity: 'critical',
        service,
        region,
        title: `${service} is actively degrading`,
        summary: `Error rate climbed ${errorRateMultiplier}x (${baselineErrorRatePct}% -> ${recentErrorRatePct}%, peaking at ${latestErrorRatePct}%) and p95 latency jumped ${p95Multiplier}x (${baselineP95Ms}ms -> ${recentP95Ms}ms, peaking at ${latestP95Ms}ms).`,
        action: `Inspect ${service} in ${region} immediately for recent deploys, saturation, or downstream timeouts.`,
      });
      continue;
    }

    if (avgP95Ms !== null && avgP95Ms >= 800) {
      alerts.push({
        id: `high-latency-${service}`,
        severity: 'warning',
        service,
        region,
        title: `${service} has chronically high p95 latency (${avgP95Ms}ms)`,
        summary: `Average p95 latency is ${avgP95Ms}ms with a ${errorRatePct}% error rate and $${costPer1kReq}/1k requests in ${region}.`,
        action: `Review query/export bottlenecks or async job offloading for ${service}.`,
      });
    }
  }

  alerts.sort((a, b) => {
    const rank = { critical: 0, warning: 1, info: 2 };
    return (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3);
  });

  return alerts;
}

/**
 * Build full API response payload: KPIs, daily time series, per-service breakdown, and alerts.
 * @param {Array<object>} filteredRecords
 * @param {Array<object>} allCleanRecords
 */
export function buildDashboardSummary(filteredRecords, allCleanRecords) {
  const kpis = computeAggregate(filteredRecords);

  const byDate = new Map();
  const byService = new Map();

  for (const row of filteredRecords) {
    if (!byDate.has(row.date)) byDate.set(row.date, []);
    byDate.get(row.date).push(row);

    if (!byService.has(row.service)) byService.set(row.service, []);
    byService.get(row.service).push(row);
  }

  const dailySeries = [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rows]) => ({
      date,
      ...computeAggregate(rows),
    }));

  const serviceSummaries = [...byService.entries()]
    .map(([service, rows]) => {
      const sorted = [...rows].sort((a, b) => a.date.localeCompare(b.date));
      const agg = computeAggregate(sorted);

      const splitIndex = sorted.length >= 14 ? sorted.length - 7 : Math.floor(sorted.length / 2);
      const baselineRows = splitIndex > 0 ? sorted.slice(0, splitIndex) : [];
      const recentRows = splitIndex > 0 ? sorted.slice(splitIndex) : sorted;

      const baselineAgg = baselineRows.length > 0 ? computeAggregate(baselineRows) : null;
      const recentAgg = recentRows.length > 0 ? computeAggregate(recentRows) : null;
      const latestRow = sorted[sorted.length - 1];

      const baselineErrorRatePct = baselineAgg ? baselineAgg.errorRatePct : null;
      const recentErrorRatePct = recentAgg ? recentAgg.errorRatePct : null;
      const baselineP95Ms = baselineAgg ? baselineAgg.avgP95Ms : null;
      const recentP95Ms = recentAgg ? recentAgg.avgP95Ms : null;

      const errorRateMultiplier =
        baselineErrorRatePct && baselineErrorRatePct > 0 && recentErrorRatePct !== null
          ? roundTo(recentErrorRatePct / baselineErrorRatePct, 2)
          : null;

      const p95Multiplier =
        baselineP95Ms && baselineP95Ms > 0 && recentP95Ms !== null
          ? roundTo(recentP95Ms / baselineP95Ms, 2)
          : null;

      const latestErrorRatePct =
        latestRow && latestRow.requests > 0
          ? roundTo((latestRow.errors / latestRow.requests) * 100, 2)
          : null;

      let status = 'healthy';
      if (
        (errorRateMultiplier !== null && recentErrorRatePct >= 1.0 && errorRateMultiplier >= 2.0) ||
        (p95Multiplier !== null && recentP95Ms >= 400 && p95Multiplier >= 2.0)
      ) {
        status = 'degrading';
      } else if (agg.avgP95Ms !== null && agg.avgP95Ms >= 800) {
        status = 'elevated';
      }

      return {
        service,
        region: sorted[0]?.region ?? 'unknown',
        daysCount: sorted.length,
        status,
        ...agg,
        baselineErrorRatePct,
        recentErrorRatePct,
        errorRateMultiplier,
        baselineP95Ms,
        recentP95Ms,
        p95Multiplier,
        latestDate: latestRow?.date ?? null,
        latestErrorRatePct,
        latestP95Ms: latestRow?.p95_ms ?? null,
      };
    })
    .sort((a, b) => {
      const rank = { degrading: 0, elevated: 1, healthy: 2 };
      return (rank[a.status] ?? 3) - (rank[b.status] ?? 3) || b.totalCostUsd - a.totalCostUsd;
    });

  const allServices = [...new Set(allCleanRecords.map((r) => r.service))].sort();
  const allDates = [...new Set(allCleanRecords.map((r) => r.date))].sort();

  const alerts = detectAlerts(serviceSummaries);

  return {
    kpis,
    dailySeries,
    serviceSummaries,
    alerts,
    meta: {
      services: allServices,
      minDate: allDates[0] ?? null,
      maxDate: allDates[allDates.length - 1] ?? null,
    },
  };
}

/**
 * Build the complete `/api/usage` JSON payload for a cleaned dataset and query params.
 * @param {{ records: Array<object>, qualityIssues: Array<object>, quarantined: Array<object>, stats: object }} cleaned
 * @param {{ service?: string, from?: string, to?: string, search?: string }} [query]
 */
export function getUsageResponsePayload(cleaned, query = {}) {
  const { service = '', from = '', to = '', search = '' } = query;
  const filteredRecords = filterRecords(cleaned.records, {
    service: String(service),
    from: String(from),
    to: String(to),
    search: String(search),
  });

  const summary = buildDashboardSummary(filteredRecords, cleaned.records);

  return {
    ...summary,
    records: filteredRecords,
    dataQuality: {
      stats: cleaned.stats,
      issues: cleaned.qualityIssues,
      quarantined: cleaned.quarantined,
    },
  };
}

/**
 * Load and clean dataset from disk.
 * @param {string} [filePath]
 */
export function loadCleanedDataset(filePath = DEFAULT_DATASET_PATH) {
  const rawJson = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(rawJson);
  return cleanUsageRecords(parsed);
}
