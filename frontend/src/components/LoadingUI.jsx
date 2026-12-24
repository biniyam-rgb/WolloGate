export function ButtonSpinner({ className = 'h-3.5 w-3.5' }) {
  return (
    <svg
      className={`animate-spin shrink-0 ${className}`}
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="3.5"
      />
      <path
        className="opacity-90"
        fill="currentColor"
        d="M4 12a8 8 0 018-8v3.5a4.5 4.5 0 00-4.5 4.5H4z"
      />
    </svg>
  );
}

export function BrandSplashLoader({ label = 'Loading...', dark = false }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={`min-h-screen w-full flex flex-col items-center justify-center gap-4 px-6 ${
        dark ? 'bg-[#0f2942] text-white' : 'bg-[#f4f6f9] text-slate-900'
      }`}
    >
      <img
        src="/wollo-university-logo.png"
        alt="Wollo University Seal"
        className="h-24 w-24 rounded-full object-cover shadow-md bg-white p-0.5 wg-logo-pulse"
      />
      <div className="text-center space-y-1">
        <p className="text-2xl font-extrabold tracking-tight">
          Wollo<span className="text-[#f5b700]">Gate</span>
        </p>
        {label && (
          <p className={`text-xs font-medium ${dark ? 'text-slate-300' : 'text-slate-500'}`}>
            {label}
          </p>
        )}
      </div>
    </div>
  );
}

export function SkeletonBlock({ className = '', style }) {
  return (
    <div
      aria-hidden="true"
      style={style}
      className={`wg-skeleton rounded-lg ${className}`}
    />
  );
}

export function TableSkeletonRows({ rows = 5, columns = 5 }) {
  const colWidths = ['w-36', 'w-28', 'w-24', 'w-20', 'w-16', 'w-24', 'w-14'];
  return (
    <div role="status" aria-label="Loading records" className="w-full overflow-x-auto">
      <span className="sr-only">Loading records...</span>
      <table className="w-full text-left">
        <thead className="bg-slate-50 border-b border-slate-200">
          <tr>
            {Array.from({ length: columns }).map((_, idx) => (
              <th key={idx} className="px-4 py-3">
                <SkeletonBlock className="h-3 w-20" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200">
          {Array.from({ length: rows }).map((_, rowIdx) => (
            <tr key={rowIdx}>
              {Array.from({ length: columns }).map((__, colIdx) => (
                <td key={colIdx} className="px-4 py-3.5">
                  <div className="space-y-1.5">
                    <SkeletonBlock
                      className={`h-3.5 ${colWidths[(rowIdx + colIdx) % colWidths.length]}`}
                    />
                    {colIdx === 0 && <SkeletonBlock className="h-2.5 w-24" />}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ListSkeletonRows({ rows = 5 }) {
  return (
    <div role="status" aria-label="Loading list" className="divide-y divide-slate-200">
      <span className="sr-only">Loading...</span>
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="p-4 flex items-center justify-between gap-4">
          <div className="space-y-2 flex-1">
            <SkeletonBlock className={`h-3.5 ${idx % 2 === 0 ? 'w-56' : 'w-44'}`} />
            <SkeletonBlock className="h-3 w-36" />
          </div>
          <SkeletonBlock className="h-6 w-20 rounded-full shrink-0" />
        </div>
      ))}
    </div>
  );
}

export function ReportCardsSkeleton({ count = 4 }) {
  return (
    <div role="status" aria-label="Loading summary cards" className="grid gap-4 sm:grid-cols-4">
      <span className="sr-only">Loading summary...</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-xl bg-white p-4 border border-slate-200 shadow-xs space-y-2.5"
        >
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="h-7 w-16" />
        </div>
      ))}
    </div>
  );
}

export function KpiCardSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-2.5">
      <SkeletonBlock className="h-8 w-20" />
      <div className="flex items-center justify-between gap-2">
        <SkeletonBlock className="h-3 w-20" />
        <SkeletonBlock className="h-3 w-16" />
      </div>
      <SkeletonBlock className="h-7 w-full rounded-md" />
    </div>
  );
}

export function LineChartSkeleton() {
  return (
    <div role="status" aria-label="Loading chart" className="h-52 flex flex-col justify-end gap-2">
      <span className="sr-only">Loading chart...</span>
      <div className="flex items-end gap-2 h-40">
        {[35, 58, 42, 75, 92, 68, 52, 64, 48, 38].map((pct, idx) => (
          <SkeletonBlock
            key={idx}
            className="flex-1 rounded-t-md"
            style={{ height: `${pct}%` }}
          />
        ))}
      </div>
      <div className="flex justify-between gap-4 pt-1">
        <SkeletonBlock className="h-2.5 w-10" />
        <SkeletonBlock className="h-2.5 w-10" />
        <SkeletonBlock className="h-2.5 w-10" />
        <SkeletonBlock className="h-2.5 w-10" />
      </div>
    </div>
  );
}

export function DonutChartSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading breakdown"
      className="h-44 flex items-center justify-center gap-6"
    >
      <span className="sr-only">Loading breakdown...</span>
      <div className="relative h-36 w-36 shrink-0">
        <SkeletonBlock className="h-36 w-36 rounded-full" />
        <div className="absolute inset-7 rounded-full bg-white" />
      </div>
      <div className="space-y-3 flex-1 max-w-44">
        <SkeletonBlock className="h-3.5 w-full" />
        <SkeletonBlock className="h-3.5 w-5/6" />
        <SkeletonBlock className="h-3.5 w-4/6" />
      </div>
    </div>
  );
}

export function BarChartSkeleton() {
  return (
    <div role="status" aria-label="Loading 7-day chart" className="h-48 flex flex-col justify-end gap-2">
      <span className="sr-only">Loading chart...</span>
      <div className="flex items-end justify-around gap-3 h-36">
        {[40, 65, 52, 85, 60, 74, 48].map((pct, idx) => (
          <div key={idx} className="flex-1 flex items-end justify-center gap-1 h-full">
            <SkeletonBlock className="w-3 rounded-t-sm" style={{ height: `${pct}%` }} />
            <SkeletonBlock
              className="w-3 rounded-t-sm"
              style={{ height: `${Math.max(20, pct - 14)}%` }}
            />
          </div>
        ))}
      </div>
      <div className="flex justify-around gap-2 pt-1">
        {Array.from({ length: 7 }).map((_, idx) => (
          <SkeletonBlock key={idx} className="h-2.5 w-7" />
        ))}
      </div>
    </div>
  );
}

export function CheckpointBarsSkeleton({ rows = 4 }) {
  return (
    <div role="status" aria-label="Loading checkpoint activity" className="space-y-3.5">
      <span className="sr-only">Loading checkpoint activity...</span>
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="space-y-1.5">
          <div className="flex justify-between gap-2">
            <SkeletonBlock className="h-3.5 w-36" />
            <SkeletonBlock className="h-3.5 w-8" />
          </div>
          <SkeletonBlock className="h-2.5 w-full rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function HealthListSkeleton({ rows = 5 }) {
  return (
    <div role="status" aria-label="Loading system health" className="divide-y divide-slate-100">
      <span className="sr-only">Loading system health...</span>
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <SkeletonBlock className="h-2.5 w-2.5 rounded-full" />
            <SkeletonBlock className="h-3.5 w-32" />
          </div>
          <SkeletonBlock className="h-3 w-16" />
        </div>
      ))}
    </div>
  );
}

export function ProgressBar({ percent = 0, label = '', detail = '', tone = 'running' }) {
  const clamped = Math.max(0, Math.min(100, Math.round(percent)));
  const fillClass =
    tone === 'error'
      ? 'bg-rose-600'
      : tone === 'success'
        ? 'bg-emerald-600'
        : 'bg-[#0f2942]';

  return (
    <div className="space-y-1.5" role="status" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span
          className={`font-semibold inline-flex items-center gap-2 ${
            tone === 'error'
              ? 'text-rose-700'
              : tone === 'success'
                ? 'text-emerald-700'
                : 'text-slate-800'
          }`}
        >
          {tone === 'running' && <ButtonSpinner className="h-3 w-3 text-[#0f2942]" />}
          {label}
        </span>
        <span className="font-mono text-slate-500">
          {detail ? `${detail} · ` : ''}
          {clamped}%
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-200 ease-out ${fillClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
