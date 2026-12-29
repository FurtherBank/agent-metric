import { useMemo, useState } from 'react';
import type { StabilityTrendPoint } from '../../types/magpie-stability';
import { formatPercent } from '../../lib/magpie-stability';

interface ModelTrendChartProps {
  trend: StabilityTrendPoint[];
  granularity: 'hour' | 'day';
  modelName: string;
}

const CHART_WIDTH = 860;
const CHART_HEIGHT = 270;
const PAD_LEFT = 46;
const PAD_RIGHT = 24;
const PAD_TOP = 18;
const PAD_BOTTOM = 36;

export function ModelTrendChart({ trend, granularity, modelName }: ModelTrendChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showSuccess, setShowSuccess] = useState(true);
  const [showRetrySuccess, setShowRetrySuccess] = useState(true);
  const [showFailure, setShowFailure] = useState(true);

  const plotW = CHART_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotH = CHART_HEIGHT - PAD_TOP - PAD_BOTTOM;

  const { maxVolume, xOf, yRate, successPath, retrySegments, failurePath, xTickIndices } = useMemo(() => {
    const n = trend.length;
    const maxVol = Math.max(...trend.map((p) => p.effectiveRequests), 1);

    const xPos = (i: number): number => {
      if (n <= 1) return PAD_LEFT + plotW / 2;
      return PAD_LEFT + (i / (n - 1)) * plotW;
    };

    const yPos = (rate: number): number => {
      const clamped = Math.max(0, Math.min(1, rate));
      return PAD_TOP + (1 - clamped) * plotH;
    };

    const succPts: string[] = [];
    const failPts: string[] = [];
    const retrySegs: string[] = [];
    let currentRetrySeg: string[] = [];

    trend.forEach((p, idx) => {
      const x = xPos(idx);
      succPts.push(`${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${yPos(p.successRate).toFixed(1)}`);
      failPts.push(`${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${yPos(p.failureRate).toFixed(1)}`);

      if (p.retrySuccessRate !== null) {
        currentRetrySeg.push(
          `${currentRetrySeg.length === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${yPos(p.retrySuccessRate).toFixed(1)}`
        );
      } else if (currentRetrySeg.length > 0) {
        retrySegs.push(currentRetrySeg.join(' '));
        currentRetrySeg = [];
      }
    });
    if (currentRetrySeg.length > 0) {
      retrySegs.push(currentRetrySeg.join(' '));
    }

    const maxTicks = 8;
    const tickIndices: number[] = [];
    if (n > 0) {
      const step = Math.max(1, Math.ceil((n - 1) / (maxTicks - 1)));
      for (let i = 0; i < n; i += step) {
        tickIndices.push(i);
      }
      if (tickIndices[tickIndices.length - 1] !== n - 1) {
        tickIndices.push(n - 1);
      }
    }

    return {
      maxVolume: maxVol,
      xOf: xPos,
      yRate: yPos,
      successPath: succPts.join(' '),
      retrySegments: retrySegs,
      failurePath: failPts.join(' '),
      xTickIndices: tickIndices,
    };
  }, [trend, plotW, plotH]);

  if (trend.length === 0) {
    return (
      <div className="flex h-[240px] items-center justify-center rounded-xl border border-dashed border-slate-200 text-sm text-slate-400">
        {modelName} 在当前时间窗口内暂无趋势数据
      </div>
    );
  }

  const activePoint = hoverIdx !== null && trend[hoverIdx] ? trend[hoverIdx] : null;
  const barWidth = Math.max(4, Math.min(22, plotW / Math.max(trend.length * 1.8, 1)));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSuccess((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition cursor-pointer ${
              showSuccess
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-400'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            最终成功率
          </button>
          <button
            type="button"
            onClick={() => setShowRetrySuccess((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition cursor-pointer ${
              showRetrySuccess
                ? 'border-sky-200 bg-sky-50 text-sky-700'
                : 'border-slate-200 bg-white text-slate-400'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-sky-500" />
            重试成功率
          </button>
          <button
            type="button"
            onClick={() => setShowFailure((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 transition cursor-pointer ${
              showFailure
                ? 'border-rose-200 bg-rose-50 text-rose-700'
                : 'border-slate-200 bg-white text-slate-400'
            }`}
          >
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            失败率
          </button>
          <span className="inline-flex items-center gap-1.5 px-1.5 text-slate-400">
            <span className="h-2.5 w-2.5 rounded-sm bg-slate-200" />
            有效请求量（{granularity === 'hour' ? '按小时' : '按天'}）
          </span>
        </div>

        <div className="min-h-[20px] text-slate-600 tabular-nums">
          {activePoint ? (
            <span className="inline-flex flex-wrap items-center gap-3 rounded-lg bg-slate-100 px-2.5 py-0.5">
              <strong className="text-slate-800">{activePoint.bucket}</strong>
              <span>请求 {activePoint.effectiveRequests}</span>
              <span className="text-emerald-700">成功 {formatPercent(activePoint.successRate)}</span>
              <span className="text-sky-700">
                重试成功 {formatPercent(activePoint.retrySuccessRate)} ({activePoint.retrySuccessCount}/{activePoint.retriedCount})
              </span>
              <span className="text-rose-600">失败 {formatPercent(activePoint.failureRate)}</span>
            </span>
          ) : (
            <span className="text-slate-400">悬停节点查看该时段精确数据</span>
          )}
        </div>
      </div>

      <div className="w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
          className="h-auto w-full min-w-[540px] select-none"
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Y-axis gridlines */}
          {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
            const y = yRate(tick);
            return (
              <g key={tick}>
                <line
                  x1={PAD_LEFT}
                  x2={CHART_WIDTH - PAD_RIGHT}
                  y1={y}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray={tick === 0 ? undefined : '4 4'}
                  strokeWidth={1}
                />
                <text
                  x={PAD_LEFT - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="#94a3b8"
                >
                  {Math.round(tick * 100)}%
                </text>
              </g>
            );
          })}

          {/* Volume background bars (max height 35% of plot) */}
          {trend.map((p, idx) => {
            const cx = xOf(idx);
            const h = (p.effectiveRequests / maxVolume) * (plotH * 0.36);
            const y = PAD_TOP + plotH - h;
            return (
              <rect
                key={`vol-${p.bucket}`}
                x={cx - barWidth / 2}
                y={y}
                width={barWidth}
                height={Math.max(h, 1)}
                rx={2}
                fill={hoverIdx === idx ? '#cbd5e1' : '#e2e8f0'}
                opacity={0.75}
              />
            );
          })}

          {/* Hover vertical guide */}
          {hoverIdx !== null && trend[hoverIdx] && (
            <line
              x1={xOf(hoverIdx)}
              x2={xOf(hoverIdx)}
              y1={PAD_TOP}
              y2={PAD_TOP + plotH}
              stroke="#0f766e"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.6}
            />
          )}

          {/* Series paths */}
          {showSuccess && trend.length > 1 && (
            <path d={successPath} fill="none" stroke="#10b981" strokeWidth={2.2} strokeLinejoin="round" />
          )}
          {showRetrySuccess &&
            retrySegments.map((seg, i) => (
              <path
                key={`retry-seg-${i}`}
                d={seg}
                fill="none"
                stroke="#0ea5e9"
                strokeWidth={2}
                strokeDasharray="5 3"
                strokeLinejoin="round"
              />
            ))}
          {showFailure && trend.length > 1 && (
            <path d={failurePath} fill="none" stroke="#f43f5e" strokeWidth={2} strokeLinejoin="round" />
          )}

          {/* Points & invisible hit targets */}
          {trend.map((p, idx) => {
            const cx = xOf(idx);
            const isHovered = hoverIdx === idx;
            const slotW = trend.length > 1 ? plotW / (trend.length - 1) : plotW;
            return (
              <g key={`pt-${p.bucket}`}>
                {showSuccess && (
                  <circle
                    cx={cx}
                    cy={yRate(p.successRate)}
                    r={isHovered ? 4.5 : trend.length <= 24 ? 2.8 : 0}
                    fill="#10b981"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                )}
                {showRetrySuccess && p.retrySuccessRate !== null && (
                  <circle
                    cx={cx}
                    cy={yRate(p.retrySuccessRate)}
                    r={isHovered ? 4.5 : 3}
                    fill="#0ea5e9"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                )}
                {showFailure && (
                  <circle
                    cx={cx}
                    cy={yRate(p.failureRate)}
                    r={isHovered ? 4.5 : trend.length <= 24 ? 2.5 : 0}
                    fill="#f43f5e"
                    stroke="#ffffff"
                    strokeWidth={1.5}
                  />
                )}
                <rect
                  x={cx - Math.max(slotW / 2, 10)}
                  y={PAD_TOP}
                  width={Math.max(slotW, 20)}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIdx(idx)}
                />
              </g>
            );
          })}

          {/* X-axis labels */}
          {xTickIndices.map((idx) => (
            <text
              key={`xtick-${trend[idx].bucket}`}
              x={xOf(idx)}
              y={CHART_HEIGHT - 12}
              textAnchor="middle"
              fontSize="11"
              fill="#64748b"
            >
              {trend[idx].label}
            </text>
          ))}
        </svg>
      </div>
    </div>
  );
}
