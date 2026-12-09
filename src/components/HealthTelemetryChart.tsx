import { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  CartesianGrid,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Activity, ArrowRight } from 'lucide-react';
import type { HealthTelemetryPointResponse } from '../api';
import {
  computeTelemetrySummary,
  filterHealthTelemetrySeries,
  type TelemetryWindow,
} from '../lib/healthTelemetrySeries';

type ChartMetricMode = 'combined' | 'failures' | 'latency';

interface HealthTelemetryChartProps {
  points: HealthTelemetryPointResponse[];
  testId?: string;
  onOpenSelfHealing?: () => void;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{
    payload?: HealthTelemetryPointResponse;
  }>;
}

function TelemetryTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const sourceTone =
    pt.source === 'measured'
      ? 'text-emerald-700 font-semibold'
      : pt.source === 'simulated'
        ? 'text-amber-700 font-semibold'
        : pt.source === 'incomplete'
          ? 'text-amber-700'
          : 'text-slate-500';

  return (
    <div className="bg-white border border-slate-200 rounded-md shadow-sm p-3 text-xs space-y-1.5 max-w-xs">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1.5 font-mono tabular-nums">
        <span className="font-semibold text-slate-900">{pt.timestamp.replace('T', ' ').replace('Z', ' UTC')}</span>
        <span className={sourceTone}>
          {pt.source.replace('_', ' ')}
          {pt.simulatedDrill && pt.source !== 'simulated' ? ' · drill' : ''}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-1 font-mono tabular-nums text-[11px]">
        <div className="text-slate-500">Critical / High</div>
        <div className={`text-right font-semibold ${pt.criticalFailures > 0 ? 'text-rose-700' : 'text-slate-800'}`}>
          {pt.criticalFailures}
        </div>
        <div className="text-slate-500">Warnings</div>
        <div className={`text-right font-semibold ${pt.warnFailures > 0 ? 'text-amber-700' : 'text-slate-800'}`}>
          {pt.warnFailures}
        </div>
        <div className="text-slate-500">Recovery Latency</div>
        <div className="text-right font-semibold text-teal-800">{pt.recoveryLatencyMs} ms</div>
        <div className="text-slate-500">Verified Recovered</div>
        <div className="text-right text-slate-800">{pt.recoveredCount}</div>
        <div className="text-slate-500">Staged Only</div>
        <div className="text-right text-slate-800">{pt.stagedCount ?? 0}</div>
        <div className="text-slate-500">Free Host RAM</div>
        <div className="text-right text-slate-800">
          {typeof pt.freeRamGb === 'number' && Number.isFinite(pt.freeRamGb)
            ? `${pt.freeRamGb.toFixed(2)} GB`
            : 'unknown'}
        </div>
      </div>

      <div className="pt-1 border-t border-slate-100 text-[11px] text-slate-600 leading-snug">
        {pt.eventSummary}
      </div>
    </div>
  );
}

export function HealthTelemetryChart({
  points,
  testId = 'health-telemetry-chart',
  onOpenSelfHealing,
}: HealthTelemetryChartProps) {
  const [windowRange, setWindowRange] = useState<TelemetryWindow>('7d');
  const [metricMode, setMetricMode] = useState<ChartMetricMode>('combined');
  const [includeDrills, setIncludeDrills] = useState(true);

  const filteredPoints = useMemo(
    () =>
      filterHealthTelemetrySeries(points, {
        window: windowRange,
        includeDrills,
      }),
    [points, windowRange, includeDrills],
  );

  const summary = useMemo(
    () => computeTelemetrySummary(filteredPoints),
    [filteredPoints],
  );

  const showFailures = metricMode === 'combined' || metricMode === 'failures';
  const showLatency = metricMode === 'combined' || metricMode === 'latency';

  return (
    <section
      data-testid={testId}
      className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200"
    >
      {/* Header & Interactive Controls */}
      <div className="p-4 flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="w-4 h-4 text-teal-700 shrink-0" />
            <h2 className="text-sm font-semibold text-slate-900">
              Historical Runtime Health Failures &amp; Recovery Latency
            </h2>
            <span className="text-slate-300" aria-hidden="true">·</span>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {summary.measuredPoints} measured · {summary.simulatedPoints} simulated · {summary.baselinePoints} baseline
            </span>
          </div>
          <p className="text-xs text-slate-500 max-w-3xl">
            Dual-axis time-series separating measured sweeps, simulated fault drills, and baseline replay. Staged approvals are tracked separately from post-apply verified recoveries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Time Window Segmented Control */}
          <div
            role="group"
            aria-label="Telemetry time window"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {(
              [
                { id: '24h', label: '24h' },
                { id: '7d', label: '7d' },
                { id: 'all', label: 'All' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`${testId}-window-${opt.id}`}
                aria-pressed={windowRange === opt.id}
                onClick={() => setWindowRange(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  windowRange === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Series Focus Segmented Control */}
          <div
            role="group"
            aria-label="Telemetry metric mode"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-md"
          >
            {(
              [
                { id: 'combined', label: 'Combined' },
                { id: 'failures', label: 'Failures' },
                { id: 'latency', label: 'Latency' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`${testId}-mode-${opt.id}`}
                aria-pressed={metricMode === opt.id}
                onClick={() => setMetricMode(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  metricMode === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Fault Drill Toggle */}
          <button
            type="button"
            data-testid={`${testId}-drills-toggle`}
            aria-pressed={includeDrills}
            onClick={() => setIncludeDrills((prev) => !prev)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 transition-colors ${
              includeDrills
                ? 'border-teal-600 bg-teal-50/50 text-teal-900'
                : 'border-slate-300 bg-white text-slate-600 hover:text-slate-900'
            }`}
          >
            Drills: {includeDrills ? 'Included' : 'Hidden'}
          </button>

          {onOpenSelfHealing && (
            <button
              type="button"
              data-testid={`${testId}-open-self-healing`}
              onClick={onOpenSelfHealing}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:border-teal-600 hover:text-teal-900 whitespace-nowrap shrink-0"
            >
              <span>Self-Healing Ops</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 4 Flat Tabular Summary Metrics (Zero Pills) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
        <div className="px-4 py-3 space-y-0.5">
          <div className="text-xs text-slate-500">Health Failures ({windowRange})</div>
          <div
            data-testid={`${testId}-total-failures`}
            className="text-lg font-semibold font-mono tabular-nums text-slate-900"
          >
            {summary.totalFailures}
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500">
            <span className={summary.measuredFailures > 0 ? 'text-rose-700 font-medium' : ''}>
              {summary.measuredFailures} measured
            </span>
            {' · '}
            <span className={summary.simulatedFailures > 0 ? 'text-amber-700 font-medium' : ''}>
              {summary.simulatedFailures} simulated
            </span>
          </div>
        </div>

        <div className="px-4 py-3 space-y-0.5">
          <div className="text-xs text-slate-500">Mean Recovery Latency</div>
          <div
            data-testid={`${testId}-avg-latency`}
            className="text-lg font-semibold font-mono tabular-nums text-teal-800"
          >
            {summary.avgRecoveryLatencyMs} ms
          </div>
          <div
            data-testid={`${testId}-recovery-staged`}
            className="text-[11px] font-mono tabular-nums text-slate-500"
          >
            {summary.totalRecovered} verified recovered · {summary.totalStaged} staged
          </div>
        </div>

        <div className="px-4 py-3 space-y-0.5">
          <div className="text-xs text-slate-500">Latency Range (Min / Peak)</div>
          <div className="text-lg font-semibold font-mono tabular-nums text-slate-900">
            {summary.minRecoveryLatencyMs}–{summary.maxRecoveryLatencyMs} ms
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500">
            p95 {summary.p95RecoveryLatencyMs} ms · peak {summary.peakFailuresInWindow} failures/sample
          </div>
        </div>

        <div className="px-4 py-3 space-y-0.5">
          <div className="text-xs text-slate-500">Telemetry Provenance</div>
          <div
            data-testid={`${testId}-measured-count`}
            className="text-lg font-semibold font-mono tabular-nums text-slate-900"
          >
            {summary.measuredPoints} measured
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500">
            {summary.simulatedPoints} drill · {summary.baselinePoints} baseline · {summary.incompletePoints} incomplete
          </div>
        </div>
      </div>

      {/* Recharts Dual-Axis ComposedChart Canvas */}
      <div className="p-4 space-y-3">
        {/* Explicit Semantic Legend (Color + Shape + Text) */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="flex flex-wrap items-center gap-4">
            {showFailures && (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-rose-600 inline-block" aria-hidden="true" />
                  <span>Critical / High Failures (count)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-[2px] bg-amber-500 inline-block" aria-hidden="true" />
                  <span>Warning / Drift Alerts (count)</span>
                </span>
              </>
            )}
            {showLatency && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 h-0.5 bg-teal-700 inline-block" aria-hidden="true" />
                <span>Recovery Latency (ms)</span>
              </span>
            )}
          </div>
          <div className="font-mono tabular-nums text-slate-500">
            {showLatency && summary.avgRecoveryLatencyMs > 0
              ? `Mean latency line: ${summary.avgRecoveryLatencyMs} ms`
              : 'Hover any point for full event provenance'}
          </div>
        </div>

        {filteredPoints.length === 0 ? (
          <div className="h-[260px] flex flex-col items-center justify-center gap-2 border border-dashed border-slate-200 rounded-md bg-slate-50/50 text-xs text-slate-500">
            <div>No telemetry points match the selected window and drill filters.</div>
            <button
              type="button"
              onClick={() => {
                setWindowRange('all');
                setIncludeDrills(true);
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            >
              Reset Chart Filters
            </button>
          </div>
        ) : (
          <div data-testid={`${testId}-canvas`} className="w-full min-w-0 h-[280px]">
            <ResponsiveContainer width="100%" height={280}>
              <ComposedChart
                data={filteredPoints}
                margin={{ top: 10, right: 16, bottom: 4, left: 0 }}
              >
                <defs>
                  <linearGradient id={`${testId}-latency-fill`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f766e" stopOpacity={0.2} />
                    <stop offset="95%" stopColor="#0f766e" stopOpacity={0.02} />
                  </linearGradient>
                </defs>

                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />

                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                  minTickGap={22}
                />

                {showFailures && (
                  <YAxis
                    yAxisId="failures"
                    orientation="left"
                    allowDecimals={false}
                    width={36}
                    tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                    tickLine={false}
                    axisLine={false}
                    label={{
                      value: 'Failures',
                      angle: -90,
                      position: 'insideLeft',
                      offset: 10,
                      style: { fill: '#64748b', fontSize: 10 },
                    }}
                  />
                )}

                {showLatency && (
                  <YAxis
                    yAxisId="latency"
                    orientation={showFailures ? 'right' : 'left'}
                    width={56}
                    tick={{ fill: '#0f766e', fontSize: 11, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v: number) => `${v}ms`}
                  />
                )}

                <Tooltip
                  content={<TelemetryTooltip />}
                  cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                />

                {showLatency && summary.avgRecoveryLatencyMs > 0 && (
                  <ReferenceLine
                    yAxisId="latency"
                    y={summary.avgRecoveryLatencyMs}
                    stroke="#64748b"
                    strokeDasharray="4 4"
                    strokeWidth={1}
                  />
                )}

                {showFailures && (
                  <Bar
                    yAxisId="failures"
                    dataKey="criticalFailures"
                    stackId="failures"
                    name="Critical / High Failures"
                    fill="#dc2626"
                    barSize={18}
                    radius={[0, 0, 0, 0]}
                    isAnimationActive={false}
                  />
                )}

                {showFailures && (
                  <Bar
                    yAxisId="failures"
                    dataKey="warnFailures"
                    stackId="failures"
                    name="Warning Alerts"
                    fill="#d97706"
                    barSize={18}
                    radius={[3, 3, 0, 0]}
                    isAnimationActive={false}
                  />
                )}

                {showLatency && (
                  <Area
                    yAxisId="latency"
                    type="monotone"
                    dataKey="recoveryLatencyMs"
                    name="Recovery Latency (ms)"
                    stroke="#0f766e"
                    strokeWidth={2}
                    fill={`url(#${testId}-latency-fill)`}
                    dot={{ r: 3, fill: '#ffffff', stroke: '#0f766e', strokeWidth: 2 }}
                    activeDot={{ r: 5, fill: '#0f766e', stroke: '#ffffff', strokeWidth: 2 }}
                    isAnimationActive={false}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  );
}
