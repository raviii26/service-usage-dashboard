import React, { useEffect, useMemo, useState } from 'react';
import TrendChart from './components/TrendChart.jsx';

function formatCompact(num) {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}k`;
  return String(num);
}

function formatMoney(num) {
  if (num === null || num === undefined) return 'Excluded';
  return `$${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export default function App() {
  const [service, setService] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showQuality, setShowQuality] = useState(false);
  const [showDailyLog, setShowDailyLog] = useState(false);
  const [sortBy, setSortBy] = useState('status');
  const [sortDir, setSortDir] = useState('asc');

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (service && service !== 'all') params.set('service', service);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    if (search.trim()) params.set('search', search.trim());

    setLoading(true);
    fetch(`/api/usage?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`API error (${res.status})`);
        return res.json();
      })
      .then((payload) => {
        setData(payload);
        setError('');
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setError(err.message || 'Failed to load usage data');
        }
      })
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [service, from, to, search]);

  const sortedServices = useMemo(() => {
    if (!data?.serviceSummaries) return [];
    const list = [...data.serviceSummaries];
    const statusRank = { degrading: 0, elevated: 1, healthy: 2 };

    list.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'status') {
        cmp = (statusRank[a.status] ?? 3) - (statusRank[b.status] ?? 3);
      } else if (sortBy === 'service') {
        cmp = a.service.localeCompare(b.service);
      } else {
        cmp = (a[sortBy] ?? -1) - (b[sortBy] ?? -1);
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return list;
  }, [data, sortBy, sortDir]);

  function handleSort(column) {
    if (sortBy === column) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortDir(column === 'service' || column === 'status' ? 'asc' : 'desc');
    }
  }

  function applyWindowPreset(days) {
    if (!data?.meta?.maxDate || !data?.meta?.minDate) return;
    if (!days) {
      setFrom('');
      setTo('');
      return;
    }
    const max = new Date(`${data.meta.maxDate}T00:00:00Z`);
    max.setUTCDate(max.getUTCDate() - (days - 1));
    const computedFrom = max.toISOString().slice(0, 10);
    setFrom(computedFrom < data.meta.minDate ? data.meta.minDate : computedFrom);
    setTo(data.meta.maxDate);
  }

  function resetFilters() {
    setService('all');
    setFrom('');
    setTo('');
    setSearch('');
  }

  const minDate = data?.meta?.minDate || '2026-10-01';
  const maxDate = data?.meta?.maxDate || '2026-10-30';
  const kpis = data?.kpis;
  const issueCount = data?.dataQuality?.stats?.issueCount ?? 0;

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <h1>Service Operations — Morning Brief</h1>
          <p className="subtitle">
            30-day reliability, latency, and spend across 8 services ({from || minDate} to {to || maxDate})
          </p>
        </div>
        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-quality"
            onClick={() => setShowQuality((v) => !v)}
          >
            {showQuality ? 'Hide' : 'Data Quality'} ({issueCount} checks)
          </button>
          {(service !== 'all' || from || to || search) && (
            <button type="button" className="btn" onClick={resetFilters}>
              Reset filters
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="alert-card critical" style={{ marginBottom: 16 }}>
          <div>
            <strong>Failed to load dashboard data:</strong> {error}
          </div>
        </div>
      )}

      {showQuality && data?.dataQuality && (
        <section className="quality-panel" aria-label="Data quality report">
          <h3>
            Data Hygiene Report ({data.dataQuality.stats.rawCount} raw rows →{' '}
            {data.dataQuality.stats.cleanCount} clean rows, {data.dataQuality.stats.quarantinedCount}{' '}
            quarantined)
          </h3>
          <p className="subtitle" style={{ margin: 0 }}>
            Rough edges detected in <code>service-usage.json</code> and handled automatically by the API:
          </p>
          <ul className="quality-list">
            {data.dataQuality.issues.map((issue, idx) => (
              <li key={idx}>
                <strong>[{issue.type}]</strong> {issue.message}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data?.alerts?.length > 0 && (
        <section className="alerts-stack" aria-label="Automated service alerts">
          {data.alerts.map((alert) => (
            <div key={alert.id} className={`alert-card ${alert.severity}`}>
              <div>
                <div>
                  <span className="alert-badge">{alert.severity}</span>
                  <span className="alert-title">{alert.title}</span>
                </div>
                <p className="alert-summary">{alert.summary}</p>
                <p className="alert-action">Next step: {alert.action}</p>
              </div>
              <button
                type="button"
                className={alert.severity === 'critical' ? 'btn btn-primary' : 'btn'}
                onClick={() => setService(service === alert.service ? 'all' : alert.service)}
              >
                {service === alert.service ? 'Show all services' : `Inspect ${alert.service}`}
              </button>
            </div>
          ))}
        </section>
      )}

      <section className="filters-card" aria-label="Dashboard filters">
        <div className="filters-grid">
          <div className="field">
            <label htmlFor="service-select">Service</label>
            <select
              id="service-select"
              value={service}
              onChange={(e) => setService(e.target.value)}
            >
              <option value="all">All services ({data?.meta?.services?.length ?? 8})</option>
              {(data?.meta?.services || []).map((svc) => (
                <option key={svc} value={svc}>
                  {svc}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="from-date">From date</label>
            <input
              id="from-date"
              type="date"
              min={minDate}
              max={to || maxDate}
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="to-date">To date</label>
            <input
              id="to-date"
              type="date"
              min={from || minDate}
              max={maxDate}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="search-input">Search service / region / date</label>
            <input
              id="search-input"
              type="search"
              placeholder="e.g. search, ap-southeast-1, 2026-10-28"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        <div className="presets">
          <span className="preset-label">Window:</span>
          <button
            type="button"
            className={`pill ${!from && !to ? 'active' : ''}`}
            onClick={() => applyWindowPreset(null)}
          >
            All 30d
          </button>
          <button type="button" className="pill" onClick={() => applyWindowPreset(14)}>
            Last 14d
          </button>
          <button type="button" className="pill" onClick={() => applyWindowPreset(7)}>
            Last 7d
          </button>

          <span className="preset-label" style={{ marginLeft: 10 }}>
            Quick focus:
          </span>
          {(data?.meta?.services || []).map((svc) => (
            <button
              key={svc}
              type="button"
              className={`pill ${service === svc ? 'active' : ''}`}
              onClick={() => setService(service === svc ? 'all' : svc)}
            >
              {svc}
            </button>
          ))}
        </div>
      </section>

      {kpis && (
        <section className="kpi-grid" aria-label="Decision metrics">
          <div className="kpi-card">
            <div className="kpi-label">Error Rate</div>
            <div
              className="kpi-value"
              style={{ color: kpis.errorRatePct >= 1 ? 'var(--critical-text)' : 'var(--text)' }}
            >
              {kpis.errorRatePct.toFixed(2)}%
            </div>
            <div className="kpi-sub">
              {kpis.totalErrors.toLocaleString()} failed of {formatCompact(kpis.totalRequests)} requests
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-label">Mean p95 Latency</div>
            <div
              className="kpi-value"
              style={{ color: (kpis.avgP95Ms ?? 0) >= 500 ? 'var(--warning-text)' : 'var(--text)' }}
            >
              {kpis.avgP95Ms !== null ? `${kpis.avgP95Ms} ms` : '—'}
            </div>
            <div className="kpi-sub">
              Across {kpis.p95SampleCount} valid samples
              {kpis.p95MissingCount > 0 ? ` (${kpis.p95MissingCount} null excluded)` : ''}
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-label">Period Spend</div>
            <div className="kpi-value">{formatMoney(kpis.totalCostUsd)}</div>
            <div className="kpi-sub">
              ${kpis.costPer1kReq.toFixed(3)} per 1k requests
              {kpis.costMissingCount > 0 ? ` (${kpis.costMissingCount} invalid excluded)` : ''}
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-label">Traffic Volume</div>
            <div className="kpi-value">{formatCompact(kpis.totalRequests)}</div>
            <div className="kpi-sub">
              {kpis.rowCount} clean service-day records{loading ? ' (updating...)' : ''}
            </div>
          </div>
        </section>
      )}

      {data && (
        <section className="charts-grid" aria-label="Trend charts">
          <TrendChart
            title="Daily Error Rate (%)"
            subtitle={service === 'all' ? 'All matching services combined' : `${service} daily error rate`}
            data={data.dailySeries}
            valueKey="errorRatePct"
            color="#dc2626"
            threshold={1.0}
            thresholdLabel="1.0% SLO"
            formatValue={(v) => `${Number(v).toFixed(2)}%`}
          />
          <TrendChart
            title="Daily Mean p95 Latency (ms)"
            subtitle={service === 'all' ? 'Mean p95 across matching services' : `${service} p95 latency`}
            data={data.dailySeries}
            valueKey="avgP95Ms"
            color="#2563eb"
            threshold={500}
            thresholdLabel="500ms budget"
            formatValue={(v) => `${Math.round(v)}ms`}
          />
        </section>
      )}

      <section className="card" aria-label="Service scorecard">
        <div className="card-header">
          <h2>Service Health & Spend Scorecard</h2>
          <span className="card-note">
            Click column headers to sort • Click any service row to focus ({sortedServices.length} shown)
          </span>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th className="clickable" onClick={() => handleSort('service')}>
                  Service
                </th>
                <th>Region</th>
                <th className="clickable" onClick={() => handleSort('status')}>
                  Status
                </th>
                <th className="num clickable" onClick={() => handleSort('totalRequests')}>
                  Requests
                </th>
                <th className="num clickable" onClick={() => handleSort('errorRatePct')}>
                  Error Rate
                </th>
                <th className="num">Err Trend (Base → 7d)</th>
                <th className="num clickable" onClick={() => handleSort('avgP95Ms')}>
                  Avg p95
                </th>
                <th className="num">p95 Trend (Base → 7d)</th>
                <th className="num clickable" onClick={() => handleSort('totalCostUsd')}>
                  Total Cost
                </th>
                <th className="num clickable" onClick={() => handleSort('costPer1kReq')}>
                  $/1k Req
                </th>
              </tr>
            </thead>
            <tbody>
              {sortedServices.length === 0 ? (
                <tr>
                  <td colSpan={10} className="empty-state">
                    No services match the current filters.
                  </td>
                </tr>
              ) : (
                sortedServices.map((row) => (
                  <tr
                    key={row.service}
                    className={`clickable ${service === row.service ? 'selected-row' : ''}`}
                    onClick={() => setService(service === row.service ? 'all' : row.service)}
                  >
                    <td>
                      <strong>{row.service}</strong>{' '}
                      {row.daysCount < 30 && service === 'all' && !from && !to && !search && (
                        <span className="muted-badge">{row.daysCount}d</span>
                      )}
                    </td>
                    <td>{row.region}</td>
                    <td>
                      <span className={`status-pill status-${row.status}`}>{row.status}</span>
                    </td>
                    <td className="num">{formatCompact(row.totalRequests)}</td>
                    <td className="num">{row.errorRatePct.toFixed(2)}%</td>
                    <td
                      className={`num ${
                        (row.errorRateMultiplier ?? 0) >= 2 && (row.recentErrorRatePct ?? 0) >= 1
                          ? 'trend-bad'
                          : 'trend-neutral'
                      }`}
                    >
                      {row.baselineErrorRatePct !== null && row.recentErrorRatePct !== null
                        ? `${row.baselineErrorRatePct}% → ${row.recentErrorRatePct}%`
                        : '—'}
                    </td>
                    <td className="num">{row.avgP95Ms !== null ? `${row.avgP95Ms} ms` : '—'}</td>
                    <td
                      className={`num ${
                        (row.p95Multiplier ?? 0) >= 2 && (row.recentP95Ms ?? 0) >= 400
                          ? 'trend-bad'
                          : 'trend-neutral'
                      }`}
                    >
                      {row.baselineP95Ms !== null && row.recentP95Ms !== null
                        ? `${row.baselineP95Ms} → ${row.recentP95Ms} ms`
                        : '—'}
                    </td>
                    <td className="num">{formatMoney(row.totalCostUsd)}</td>
                    <td className="num">${row.costPer1kReq.toFixed(3)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-label="Daily records">
        <div className="card-header">
          <h2>Daily Usage Records ({data?.records?.length ?? 0})</h2>
          <button type="button" className="btn" onClick={() => setShowDailyLog((v) => !v)}>
            {showDailyLog ? 'Collapse table' : 'Inspect daily rows'}
          </button>
        </div>

        {showDailyLog && (
          <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Service</th>
                  <th>Region</th>
                  <th className="num">Requests</th>
                  <th className="num">Errors</th>
                  <th className="num">Error %</th>
                  <th className="num">p95 (ms)</th>
                  <th className="num">Cost (USD)</th>
                </tr>
              </thead>
              <tbody>
                {(data?.records || [])
                  .slice()
                  .reverse()
                  .map((r) => {
                    const errPct = r.requests > 0 ? ((r.errors / r.requests) * 100).toFixed(2) : '0.00';
                    return (
                      <tr key={`${r.date}-${r.service}`}>
                        <td>{r.date}</td>
                        <td>{r.service}</td>
                        <td>{r.region}</td>
                        <td className="num">{r.requests.toLocaleString()}</td>
                        <td className="num">{r.errors.toLocaleString()}</td>
                        <td className="num">{errPct}%</td>
                        <td className="num">
                          {r.p95_ms !== null ? `${r.p95_ms} ms` : <span className="muted-badge">null</span>}
                        </td>
                        <td className="num">
                          {r.cost_usd !== null ? (
                            formatMoney(r.cost_usd)
                          ) : (
                            <span className="muted-badge">excluded</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
