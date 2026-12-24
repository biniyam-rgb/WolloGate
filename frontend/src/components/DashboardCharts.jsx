import { useState } from 'react';

function niceScale(maxVal) {
  if (maxVal <= 2) return { yMax: 2, yTicks: [0, 1, 2] };
  if (maxVal <= 4) return { yMax: 4, yTicks: [0, 1, 2, 3, 4] };
  if (maxVal <= 5) return { yMax: 5, yTicks: [0, 1, 2, 3, 4, 5] };
  if (maxVal <= 10) return { yMax: 10, yTicks: [0, 2, 4, 6, 8, 10] };

  const rawStep = maxVal / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  const niceNorm = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10;
  const step = Math.ceil(niceNorm * magnitude);
  const yMax = step * 4;
  return { yMax, yTicks: [0, step, step * 2, step * 3, yMax] };
}

export function Sparkline({ values = [], color = '#0f2942' }) {
  const safe = values.length === 0 ? [0, 0] : values.length === 1 ? [values[0], values[0]] : values;
  const w = 220;
  const h = 34;
  const padX = 2;
  const padY = 4;
  const minVal = Math.min(...safe);
  const maxVal = Math.max(...safe);
  const span = maxVal - minVal;

  const points = safe.map((v, idx) => {
    const x = padX + (idx / Math.max(1, safe.length - 1)) * (w - padX * 2);
    const y =
      span === 0
        ? h - padY - (v > 0 ? 10 : 2)
        : h - padY - ((v - minVal) / span) * (h - padY * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-8 overflow-visible" aria-hidden="true">
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points.join(' ')}
      />
    </svg>
  );
}

export function EntriesLineChart({ series = [], peak = null, range = 'today' }) {
  const [hoverIdx, setHoverIdx] = useState(null);

  const w = 640;
  const h = 215;
  const padL = 36;
  const padR = 16;
  const padT = 26;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const safeSeries = series.length > 0 ? series : [{ label: '08:00', short_label: '08', allowed: 0, denied: 0 }];
  const maxRaw = Math.max(0, ...safeSeries.flatMap((d) => [d.allowed || 0, d.denied || 0]));
  const hasAnyDenied = safeSeries.some((d) => (d.denied || 0) > 0);
  const { yMax, yTicks } = niceScale(maxRaw);

  const xFor = (i) =>
    safeSeries.length <= 1
      ? padL + plotW / 2
      : padL + (i / (safeSeries.length - 1)) * plotW;
  const yFor = (val) => padT + plotH - (val / yMax) * plotH;

  const allowedPoints = safeSeries.map((d, i) => `${xFor(i).toFixed(1)},${yFor(d.allowed || 0).toFixed(1)}`);
  const deniedPoints = safeSeries.map((d, i) => `${xFor(i).toFixed(1)},${yFor(d.denied || 0).toFixed(1)}`);
  const allowedAreaPoints = [
    `${xFor(0).toFixed(1)},${yFor(0).toFixed(1)}`,
    ...allowedPoints,
    `${xFor(safeSeries.length - 1).toFixed(1)},${yFor(0).toFixed(1)}`,
  ];

  const labelStep =
    range === 'today'
      ? Math.max(1, Math.ceil(safeSeries.length / 8))
      : range === '7d'
        ? 1
        : Math.max(1, Math.ceil(safeSeries.length / 6));

  const activePoint = hoverIdx !== null && safeSeries[hoverIdx] ? safeSeries[hoverIdx] : null;
  const peakIdx = peak && typeof peak.index === 'number' && safeSeries[peak.index] ? peak.index : null;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 min-h-5">
        <span>
          {activePoint
            ? `${activePoint.label}: ${activePoint.allowed} allowed · ${activePoint.denied} denied`
            : peak
              ? `Peak interval: ${peak.label} (${peak.total} scan${peak.total === 1 ? '' : 's'})`
              : 'No student entry scans recorded in this period yet'}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-52 select-none"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="wgAllowedArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f2942" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0f2942" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {yTicks.map((tick, idx) => {
          const y = yFor(tick);
          return (
            <g key={`${tick}-${idx}`}>
              <line
                x1={padL}
                y1={y}
                x2={w - padR}
                y2={y}
                stroke={tick === 0 ? '#cbd5e1' : '#e2e8f0'}
                strokeWidth="1"
              />
              <text
                x={padL - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-slate-500 text-[10px]"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {maxRaw > 0 && (
          <polygon fill="url(#wgAllowedArea)" points={allowedAreaPoints.join(' ')} />
        )}

        <polyline
          fill="none"
          stroke="#991b1b"
          strokeWidth={hasAnyDenied ? '2.2' : '1.4'}
          strokeOpacity={hasAnyDenied ? '1' : '0.4'}
          strokeDasharray={hasAnyDenied ? undefined : '4 4'}
          strokeLinecap="round"
          strokeLinejoin="round"
          points={deniedPoints.join(' ')}
        />

        <polyline
          fill="none"
          stroke="#0f2942"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={allowedPoints.join(' ')}
        />

        {safeSeries.map((d, i) => {
          const cx = xFor(i);
          return (
            <g key={`dots-${d.label}-${i}`}>
              {(d.denied || 0) > 0 && (
                <circle
                  cx={cx}
                  cy={yFor(d.denied)}
                  r="4"
                  fill="#991b1b"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              )}
              {(d.allowed || 0) > 0 && (
                <circle
                  cx={cx}
                  cy={yFor(d.allowed)}
                  r="4.2"
                  fill="#0f2942"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              )}
            </g>
          );
        })}

        {peakIdx !== null && peak && peak.total > 0 && (
          (() => {
            const px = xFor(peakIdx);
            const peakPoint = safeSeries[peakIdx];
            const peakVal = Math.max(peakPoint.allowed || 0, peakPoint.denied || 0);
            const py = yFor(peakVal);
            const pillText = `Peak ${peak.label} (${peak.total})`;
            const pillW = Math.max(92, pillText.length * 6.2 + 16);
            const pillX = Math.min(Math.max(px - pillW / 2, padL), w - padR - pillW);
            const pillY = Math.max(4, py - 28);

            return (
              <g>
                <circle cx={px} cy={py} r="5.5" fill="#f5b700" stroke="#0f2942" strokeWidth="2" />
                <rect x={pillX} y={pillY} width={pillW} height="18" rx="6" fill="#0f2942" />
                <text
                  x={pillX + pillW / 2}
                  y={pillY + 12}
                  textAnchor="middle"
                  className="fill-white text-[9.5px] font-semibold"
                >
                  {pillText}
                </text>
              </g>
            );
          })()
        )}

        {hoverIdx !== null && safeSeries[hoverIdx] && (
          <g>
            <line
              x1={xFor(hoverIdx)}
              y1={padT}
              x2={xFor(hoverIdx)}
              y2={padT + plotH}
              stroke="#94a3b8"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <circle
              cx={xFor(hoverIdx)}
              cy={yFor(safeSeries[hoverIdx].allowed || 0)}
              r="4"
              fill="#0f2942"
              stroke="#ffffff"
              strokeWidth="1.5"
            />
            <circle
              cx={xFor(hoverIdx)}
              cy={yFor(safeSeries[hoverIdx].denied || 0)}
              r="3.5"
              fill="#991b1b"
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          </g>
        )}

        {safeSeries.map((d, i) => {
          const x = xFor(i);
          const showLabel = i % labelStep === 0 || i === safeSeries.length - 1;
          const colWidth = plotW / Math.max(1, safeSeries.length);

          return (
            <g key={`${d.label}-${i}`}>
              {showLabel && (
                <text
                  x={x}
                  y={h - 8}
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px]"
                >
                  {d.short_label || d.label}
                </text>
              )}
              <rect
                x={x - colWidth / 2}
                y={padT}
                width={Math.max(10, colWidth)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function ComputersDonutChart({ breakdown = {} }) {
  const total = Number(breakdown.total || 0);
  const inside = Number(breakdown.inside_campus || 0);
  const outside = Number(breakdown.outside_campus || 0);
  const inactive = Number(breakdown.inactive || 0);

  const radius = 62;
  const circumference = 2 * Math.PI * radius;

  const segments = [
    { key: 'inside', label: 'Inside campus', value: inside, color: '#0f2942' },
    { key: 'outside', label: 'Outside campus', value: outside, color: '#eab308' },
    { key: 'inactive', label: 'Inactive', value: inactive, color: '#cbd5e1' },
  ];

  let offsetAcc = 0;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative h-44 w-44 shrink-0">
        <svg viewBox="0 0 180 180" className="h-full w-full">
          <circle
            cx="90"
            cy="90"
            r={radius}
            fill="none"
            stroke="#e2e8f0"
            strokeWidth="22"
          />

          {total > 0 &&
            segments.map((seg) => {
              if (seg.value <= 0) return null;
              const length = (seg.value / total) * circumference;
              const currentOffset = offsetAcc;
              offsetAcc += length;

              return (
                <circle
                  key={seg.key}
                  cx="90"
                  cy="90"
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth="22"
                  strokeDasharray={`${length} ${circumference - length}`}
                  strokeDashoffset={-currentOffset}
                  transform="rotate(-90 90 90)"
                />
              );
            })}
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-2xl font-bold text-slate-900">{total}</span>
          <span className="text-xs text-slate-500">computers</span>
        </div>
      </div>

      <div className="w-full space-y-3">
        {segments.map((seg) => (
          <div key={seg.key} className="flex items-center justify-between text-sm">
            <span className="inline-flex items-center gap-2.5 text-slate-700">
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: seg.color }}
              />
              {seg.label}
            </span>
            <span className="font-semibold text-slate-900">{seg.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function MovementsBarChart({ days = [] }) {
  const [hoveredDay, setHoveredDay] = useState(null);

  const w = 560;
  const h = 205;
  const padL = 34;
  const padR = 14;
  const padT = 16;
  const padB = 28;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const safeDays = days.length > 0 ? days : [];
  const maxRaw = Math.max(0, ...safeDays.flatMap((d) => [d.exits || 0, d.returns || 0]));
  const { yMax, yTicks } = niceScale(maxRaw);
  const yFor = (v) => padT + plotH - (v / yMax) * plotH;

  const groupWidth = safeDays.length > 0 ? plotW / safeDays.length : plotW;
  const barW = Math.min(20, Math.max(10, groupWidth * 0.28));

  return (
    <div className="space-y-2">
      <div className="text-xs text-slate-500 min-h-5">
        {hoveredDay
          ? `${hoveredDay.label}: ${hoveredDay.exits} exit(s) · ${hoveredDay.returns} return(s)`
          : 'Daily exit and return verifications across the last 7 days'}
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-48 select-none"
        onMouseLeave={() => setHoveredDay(null)}
      >
        {yTicks.map((tick, idx) => {
          const y = yFor(tick);
          return (
            <g key={`${tick}-${idx}`}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#e2e8f0" strokeWidth="1" />
              <text x={padL - 8} y={y + 3} textAnchor="end" className="fill-slate-400 text-[10px]">
                {tick}
              </text>
            </g>
          );
        })}

        {safeDays.map((day, idx) => {
          const centerX = padL + idx * groupWidth + groupWidth / 2;
          const exitY = yFor(day.exits || 0);
          const exitH = padT + plotH - exitY;
          const returnY = yFor(day.returns || 0);
          const returnH = padT + plotH - returnY;

          return (
            <g
              key={day.date || idx}
              onMouseEnter={() => setHoveredDay(day)}
              className="cursor-default"
            >
              <rect
                x={centerX - barW - 2}
                y={exitH > 0 ? exitY : padT + plotH - 1}
                width={barW}
                height={Math.max(1, exitH)}
                rx="3"
                fill="#0f2942"
              />
              <rect
                x={centerX + 2}
                y={returnH > 0 ? returnY : padT + plotH - 1}
                width={barW}
                height={Math.max(1, returnH)}
                rx="3"
                fill="#eab308"
              />
              <text
                x={centerX}
                y={h - 8}
                textAnchor="middle"
                className="fill-slate-500 text-[10px]"
              >
                {day.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
