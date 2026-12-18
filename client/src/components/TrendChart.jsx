import React, { useState } from 'react';

/**
 * Lightweight responsive SVG line/area chart with hover inspection.
 */
export default function TrendChart({
  title,
  subtitle,
  data,
  valueKey,
  color = '#2563eb',
  formatValue = (v) => String(v),
  threshold = null,
  thresholdLabel = '',
}) {
  const [hoverIndex, setHoverIndex] = useState(null);

  const validPoints = data.map((d, i) => ({
    index: i,
    date: d.date,
    value: d[valueKey],
    raw: d,
  }));

  const numericValues = validPoints.map((p) => p.value).filter((v) => v !== null && v !== undefined);
  if (numericValues.length === 0) {
    return (
      <div className="card" style={{ marginBottom: 0 }}>
        <div className="card-header">
          <h2>{title}</h2>
          <span className="card-note">{subtitle}</span>
        </div>
        <div className="empty-state">No data points in current filter</div>
      </div>
    );
  }

  const width = 560;
  const height = 210;
  const pad = { top: 16, right: 18, bottom: 28, left: 48 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;

  const maxVal = Math.max(...numericValues, threshold ?? 0) * 1.1 || 1;
  const minVal = 0;

  const xFor = (i) => {
    if (validPoints.length === 1) return pad.left + innerW / 2;
    return pad.left + (i / (validPoints.length - 1)) * innerW;
  };
  const yFor = (val) => pad.top + innerH - ((val - minVal) / (maxVal - minVal)) * innerH;

  const segments = [];
  let current = [];
  for (const pt of validPoints) {
    if (pt.value === null || pt.value === undefined) {
      if (current.length) segments.push(current);
      current = [];
    } else {
      current.push(pt);
    }
  }
  if (current.length) segments.push(current);

  const activePoint = hoverIndex !== null ? validPoints[hoverIndex] : validPoints[validPoints.length - 1];

  const yTicks = [0, 0.5, 1].map((ratio) => {
    const val = minVal + (maxVal - minVal) * ratio;
    return { val, y: yFor(val) };
  });

  return (
    <div className="card" style={{ marginBottom: 0 }}>
      <div className="card-header">
        <h2>{title}</h2>
        <span className="card-note">{subtitle}</span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        onMouseLeave={() => setHoverIndex(null)}
      >
        {yTicks.map((t, idx) => (
          <g key={idx}>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={t.y}
              y2={t.y}
              stroke="#e2e8f0"
              strokeDasharray="3 3"
            />
            <text x={pad.left - 8} y={t.y + 4} textAnchor="end" fontSize="11" fill="#64748b">
              {formatValue(t.val)}
            </text>
          </g>
        ))}

        {threshold !== null && threshold <= maxVal && (
          <g>
            <line
              x1={pad.left}
              x2={width - pad.right}
              y1={yFor(threshold)}
              y2={yFor(threshold)}
              stroke="#ef4444"
              strokeDasharray="4 4"
              strokeWidth="1.2"
            />
            {thresholdLabel && (
              <text
                x={width - pad.right}
                y={yFor(threshold) - 5}
                textAnchor="end"
                fontSize="10"
                fill="#b91c1c"
                fontWeight="600"
              >
                {thresholdLabel}
              </text>
            )}
          </g>
        )}

        {segments.map((seg, sIdx) => {
          const d = seg
            .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${xFor(pt.index).toFixed(1)} ${yFor(pt.value).toFixed(1)}`)
            .join(' ');
          return <path key={sIdx} d={d} fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round" />;
        })}

        {validPoints.map((pt) => {
          if (pt.value === null || pt.value === undefined) return null;
          const isHovered = hoverIndex === pt.index;
          return (
            <circle
              key={pt.date}
              cx={xFor(pt.index)}
              cy={yFor(pt.value)}
              r={isHovered ? 5 : 2.6}
              fill={isHovered ? '#0f172a' : color}
              stroke="#fff"
              strokeWidth="1.2"
            />
          );
        })}

        {validPoints.map((pt) => {
          const slotW = validPoints.length > 1 ? innerW / (validPoints.length - 1) : innerW;
          return (
            <rect
              key={`hit-${pt.date}`}
              x={xFor(pt.index) - slotW / 2}
              y={pad.top}
              width={Math.max(slotW, 10)}
              height={innerH}
              fill="transparent"
              onMouseEnter={() => setHoverIndex(pt.index)}
            />
          );
        })}

        {validPoints.length > 0 && (
          <>
            <text x={pad.left} y={height - 6} fontSize="11" fill="#64748b">
              {validPoints[0].date.slice(5)}
            </text>
            {validPoints.length > 2 && (
              <text
                x={xFor(Math.floor(validPoints.length / 2))}
                y={height - 6}
                textAnchor="middle"
                fontSize="11"
                fill="#64748b"
              >
                {validPoints[Math.floor(validPoints.length / 2)].date.slice(5)}
              </text>
            )}
            <text x={width - pad.right} y={height - 6} textAnchor="end" fontSize="11" fill="#64748b">
              {validPoints[validPoints.length - 1].date.slice(5)}
            </text>
          </>
        )}
      </svg>

      <div className="chart-tooltip">
        {activePoint && (
          <>
            <span>
              <strong>{activePoint.date}</strong>
            </span>
            <span>
              Value:{' '}
              <strong>
                {activePoint.value !== null && activePoint.value !== undefined
                  ? formatValue(activePoint.value)
                  : 'Missing'}
              </strong>
            </span>
            <span>Requests: {activePoint.raw.totalRequests.toLocaleString()}</span>
            <span>Errors: {activePoint.raw.totalErrors.toLocaleString()}</span>
          </>
        )}
      </div>
    </div>
  );
}
