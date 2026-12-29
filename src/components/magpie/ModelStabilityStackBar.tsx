import { Tooltip } from 'antd';
import type { ModelStabilityMetrics } from '../../types/magpie-stability';
import {
  formatPercent,
  getFailureRateTone,
  getRetrySuccessTone,
  getSuccessRateTone,
  toneTextClass,
} from '../../lib/magpie-stability';

interface ModelStabilityStackBarProps {
  models: ModelStabilityMetrics[];
  selectedModelName: string | null;
  includeCanceled?: boolean;
  onSelectModel: (model: string) => void;
}

export function ModelStabilityStackBar({
  models,
  selectedModelName,
  includeCanceled = false,
  onSelectModel,
}: ModelStabilityStackBarProps) {
  if (models.length === 0) {
    return (
      <div className="py-10 text-center text-sm text-slate-400">
        当前筛选条件下暂无模型请求数据
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
            首试直接成功
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" />
            重试后成功
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-orange-500" />
            重试后仍失败
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm bg-rose-600" />
            未重试直接失败
          </span>
          {includeCanceled && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-slate-300" />
              499 取消
            </span>
          )}
        </div>
        <span className="text-slate-400">点击任意模型行切换下方深度视角</span>
      </div>

      <div className="space-y-2">
        {models.map((item) => {
          const isSelected = item.model === selectedModelName;
          const denom = Math.max(
            item.firstSuccessCount +
              item.retrySuccessCount +
              item.retryFailedCount +
              item.directFailedCount +
              (includeCanceled ? item.canceledCount : 0),
            1
          );
          const firstPct = (item.firstSuccessCount / denom) * 100;
          const retryOkPct = (item.retrySuccessCount / denom) * 100;
          const retryFailPct = (item.retryFailedCount / denom) * 100;
          const directFailPct = (item.directFailedCount / denom) * 100;
          const canceledPct = includeCanceled ? (item.canceledCount / denom) * 100 : 0;

          const tooltipTitle = (
            <div className="space-y-1 text-xs">
              <div className="font-semibold text-white">{item.model}</div>
              <div>有效逻辑请求：{item.effectiveRequests.toLocaleString()}</div>
              <div>首试成功：{item.firstSuccessCount.toLocaleString()} ({formatPercent(item.firstSuccessRate)})</div>
              <div>重试成功：{item.retrySuccessCount.toLocaleString()}（重试成功率 {formatPercent(item.retrySuccessRate)}）</div>
              <div>重试后失败：{item.retryFailedCount.toLocaleString()}</div>
              <div>直接失败：{item.directFailedCount.toLocaleString()}</div>
              {item.canceledCount > 0 && <div>499 取消：{item.canceledCount.toLocaleString()}</div>}
            </div>
          );

          return (
            <button
              key={item.model}
              type="button"
              onClick={() => onSelectModel(item.model)}
              className={`w-full rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
                isSelected
                  ? 'border-teal-500 bg-teal-50/50 shadow-sm ring-1 ring-teal-500/30'
                  : 'border-slate-200/80 bg-white hover:border-teal-300 hover:bg-slate-50/80'
              }`}
            >
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`truncate font-mono text-sm font-semibold ${
                      isSelected ? 'text-teal-900' : 'text-slate-800'
                    }`}
                  >
                    {item.model}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                    {item.effectiveRequests.toLocaleString()} 次
                  </span>
                  {item.reportedOnly && (
                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] text-indigo-600">
                      仅上报
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
                  <span>
                    <span className="text-slate-400">成功率 </span>
                    <strong className={toneTextClass(getSuccessRateTone(item.successRate))}>
                      {formatPercent(item.successRate)}
                    </strong>
                  </span>
                  <span>
                    <span className="text-slate-400">重试成功 </span>
                    <strong className={toneTextClass(getRetrySuccessTone(item.retrySuccessRate))}>
                      {formatPercent(item.retrySuccessRate)}
                    </strong>
                  </span>
                  <span>
                    <span className="text-slate-400">失败率 </span>
                    <strong className={toneTextClass(getFailureRateTone(item.failureRate))}>
                      {formatPercent(item.failureRate)}
                    </strong>
                  </span>
                </div>
              </div>

              <Tooltip title={tooltipTitle} placement="top">
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100">
                  {firstPct > 0 && (
                    <div
                      className="h-full bg-emerald-500 transition-all duration-300"
                      style={{ width: `${firstPct}%` }}
                    />
                  )}
                  {retryOkPct > 0 && (
                    <div
                      className="h-full bg-sky-500 transition-all duration-300"
                      style={{ width: `${retryOkPct}%` }}
                    />
                  )}
                  {retryFailPct > 0 && (
                    <div
                      className="h-full bg-orange-500 transition-all duration-300"
                      style={{ width: `${retryFailPct}%` }}
                    />
                  )}
                  {directFailPct > 0 && (
                    <div
                      className="h-full bg-rose-600 transition-all duration-300"
                      style={{ width: `${directFailPct}%` }}
                    />
                  )}
                  {canceledPct > 0 && (
                    <div
                      className="h-full bg-slate-300 transition-all duration-300"
                      style={{ width: `${canceledPct}%` }}
                    />
                  )}
                </div>
              </Tooltip>
            </button>
          );
        })}
      </div>
    </div>
  );
}
