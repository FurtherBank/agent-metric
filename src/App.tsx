import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Segmented,
  Select,
  Spin,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  fetchMagpieStability,
  formatDurationMs,
  formatLocalTime,
  formatPercent,
  getFailureRateTone,
  getRetrySuccessTone,
  getSuccessRateTone,
  toneBadgeClass,
  toneTextClass,
} from './lib/magpie-stability';
import type {
  ErrorBreakdownItem,
  MagpieStabilityResponse,
  ModelStabilityMetrics,
  RecentIncidentItem,
  StabilityTimeRange,
} from './types/magpie-stability';
import { ModelStabilityStackBar } from './components/magpie/ModelStabilityStackBar';
import { ModelTrendChart } from './components/magpie/ModelTrendChart';

const { Title, Text } = Typography;

const RANGE_OPTIONS: { label: string; value: StabilityTimeRange }[] = [
  { label: '近 24 小时', value: '24h' },
  { label: '近 7 天', value: '7d' },
  { label: '近 30 天', value: '30d' },
  { label: '全部历史', value: 'all' },
];

function statusTagColor(status: number): string {
  if (status === 200) return 'green';
  if (status === 499) return 'default';
  if (status === 529 || status === 429) return 'volcano';
  if (status >= 500) return 'red';
  if (status >= 400) return 'orange';
  return 'default';
}

export default function App() {
  const [range, setRange] = useState<StabilityTimeRange>('30d');
  const [provider, setProvider] = useState<string | undefined>(undefined);
  const [agent, setAgent] = useState<string | undefined>(undefined);
  const [excludeCanceled, setExcludeCanceled] = useState<boolean>(true);
  const [includeReported, setIncludeReported] = useState<boolean>(false);
  const [selectedModelName, setSelectedModelName] = useState<string | undefined>(undefined);
  const [modelSearch, setModelSearch] = useState<string>('');
  const [refreshTick, setRefreshTick] = useState<number>(0);

  const [data, setData] = useState<MagpieStabilityResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const detailSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    (async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchMagpieStability(
          {
            range,
            provider,
            agent,
            model: selectedModelName,
            includeCanceled: !excludeCanceled,
            includeReported,
          },
          controller.signal
        );
        if (!active) return;
        setData(res);
      } catch (err) {
        if (!active) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setErrorMsg(err instanceof Error ? err.message : '加载 Magpie 稳定性数据失败');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      controller.abort();
    };
  }, [range, provider, agent, excludeCanceled, includeReported, selectedModelName, refreshTick]);

  const handleSelectModel = useCallback((model: string, scrollToDetail = false) => {
    setSelectedModelName(model);
    if (scrollToDetail) {
      requestAnimationFrame(() => {
        detailSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }, []);

  const filteredModels = useMemo(() => {
    const list = data?.models ?? [];
    const q = modelSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.model.toLowerCase().includes(q) ||
        m.providers.some((p) => p.toLowerCase().includes(q)) ||
        m.agents.some((a) => a.toLowerCase().includes(q))
    );
  }, [data?.models, modelSearch]);

  const activeModelName = data?.selectedModel?.model ?? null;

  const modelColumns: ColumnsType<ModelStabilityMetrics> = useMemo(
    () => [
      {
        title: '模型',
        dataIndex: 'model',
        key: 'model',
        fixed: 'left',
        width: 220,
        sorter: (a, b) => a.model.localeCompare(b.model),
        render: (model: string, record) => (
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-sm font-semibold text-slate-800">{model}</span>
              {record.reportedOnly && (
                <Tag color="geekblue" className="!mr-0 text-[11px]">
                  仅上报
                </Tag>
              )}
            </div>
            <div className="flex flex-wrap gap-1">
              {record.providers.map((p) => (
                <span key={p} className="rounded bg-slate-100 px-1.5 py-0.2 text-[11px] text-slate-500">
                  {p}
                </span>
              ))}
            </div>
          </div>
        ),
      },
      {
        title: '有效请求',
        dataIndex: 'effectiveRequests',
        key: 'effectiveRequests',
        align: 'right',
        width: 105,
        defaultSortOrder: 'descend',
        sorter: (a, b) => a.effectiveRequests - b.effectiveRequests,
        render: (val: number, record) => (
          <div className="tabular-nums">
            <div className="font-semibold text-slate-800">{val.toLocaleString()}</div>
            {record.canceledCount > 0 && (
              <div className="text-[11px] text-slate-400">499: {record.canceledCount}</div>
            )}
          </div>
        ),
      },
      {
        title: '最终成功率',
        dataIndex: 'successRate',
        key: 'successRate',
        align: 'right',
        width: 118,
        sorter: (a, b) => a.successRate - b.successRate,
        render: (rate: number) => (
          <span
            className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums ${toneBadgeClass(
              getSuccessRateTone(rate)
            )}`}
          >
            {formatPercent(rate)}
          </span>
        ),
      },
      {
        title: '首试成功率',
        dataIndex: 'firstSuccessRate',
        key: 'firstSuccessRate',
        align: 'right',
        width: 112,
        sorter: (a, b) => a.firstSuccessRate - b.firstSuccessRate,
        render: (rate: number, record) => (
          <div className="tabular-nums">
            <div className={`font-medium ${toneTextClass(getSuccessRateTone(rate))}`}>
              {formatPercent(rate)}
            </div>
            <div className="text-[11px] text-slate-400">{record.firstSuccessCount.toLocaleString()}</div>
          </div>
        ),
      },
      {
        title: '触发重试',
        dataIndex: 'retriedCount',
        key: 'retriedCount',
        align: 'right',
        width: 110,
        sorter: (a, b) => a.retriedCount - b.retriedCount,
        render: (count: number, record) => (
          <div className="tabular-nums">
            <div className="font-medium text-slate-700">{count.toLocaleString()}</div>
            <div className="text-[11px] text-slate-400">占比 {formatPercent(record.retryTriggerRate)}</div>
          </div>
        ),
      },
      {
        title: '重试成功率',
        dataIndex: 'retrySuccessRate',
        key: 'retrySuccessRate',
        align: 'right',
        width: 125,
        sorter: (a, b) => (a.retrySuccessRate ?? -1) - (b.retrySuccessRate ?? -1),
        render: (rate: number | null, record) => (
          <div className="tabular-nums">
            <span
              className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${toneBadgeClass(
                getRetrySuccessTone(rate)
              )}`}
            >
              {formatPercent(rate)}
            </span>
            {record.retriedCount > 0 && (
              <div className="mt-0.5 text-[11px] text-slate-400">
                {record.retrySuccessCount}/{record.retriedCount}
              </div>
            )}
          </div>
        ),
      },
      {
        title: '最终失败率',
        dataIndex: 'failureRate',
        key: 'failureRate',
        align: 'right',
        width: 118,
        sorter: (a, b) => a.failureRate - b.failureRate,
        render: (rate: number, record) => (
          <div className="tabular-nums">
            <span
              className={`inline-block rounded-md border px-2 py-0.5 text-xs font-semibold ${toneBadgeClass(
                getFailureRateTone(rate)
              )}`}
            >
              {formatPercent(rate)}
            </span>
            <div className="mt-0.5 text-[11px] text-slate-400">
              {(record.directFailedCount + record.retryFailedCount).toLocaleString()} 次
            </div>
          </div>
        ),
      },
      {
        title: '平均尝试',
        dataIndex: 'avgAttempts',
        key: 'avgAttempts',
        align: 'right',
        width: 96,
        sorter: (a, b) => a.avgAttempts - b.avgAttempts,
        render: (val: number) => (
          <span className="font-mono text-xs text-slate-700 tabular-nums">{val.toFixed(2)}x</span>
        ),
      },
      {
        title: '耗时 P50 / P95',
        key: 'latency',
        align: 'right',
        width: 130,
        sorter: (a, b) => (a.p50Ms ?? 0) - (b.p50Ms ?? 0),
        render: (_: unknown, record) => (
          <div className="font-mono text-xs text-slate-600 tabular-nums">
            {formatDurationMs(record.p50Ms)} / {formatDurationMs(record.p95Ms)}
          </div>
        ),
      },
    ],
    []
  );

  const errorColumns: ColumnsType<ErrorBreakdownItem> = useMemo(
    () => [
      {
        title: '状态码',
        dataIndex: 'status',
        key: 'status',
        width: 82,
        render: (status: number) => <Tag color={statusTagColor(status)}>{status || 'ERR'}</Tag>,
      },
      {
        title: '错误类型',
        dataIndex: 'errorType',
        key: 'errorType',
        width: 165,
        render: (val: string) => <span className="font-mono text-xs text-slate-700">{val}</span>,
      },
      {
        title: '次数 / 占比',
        dataIndex: 'count',
        key: 'count',
        width: 110,
        align: 'right',
        render: (count: number, rec) => (
          <span className="text-xs font-medium text-slate-800 tabular-nums">
            {count} <span className="text-slate-400">({formatPercent(rec.ratio)})</span>
          </span>
        ),
      },
      {
        title: '示例信息',
        dataIndex: 'sampleMessage',
        key: 'sampleMessage',
        ellipsis: true,
        render: (msg: string) =>
          msg ? (
            <Tooltip title={msg}>
              <span className="text-xs text-slate-500">{msg}</span>
            </Tooltip>
          ) : (
            <span className="text-xs text-slate-300">—</span>
          ),
      },
    ],
    []
  );

  const incidentColumns: ColumnsType<RecentIncidentItem> = useMemo(
    () => [
      {
        title: '时间',
        dataIndex: 'time',
        key: 'time',
        width: 130,
        render: (t: string) => (
          <span className="font-mono text-xs text-slate-600 tabular-nums">{formatLocalTime(t)}</span>
        ),
      },
      {
        title: '结果',
        dataIndex: 'outcome',
        key: 'outcome',
        width: 100,
        render: (outcome: RecentIncidentItem['outcome']) => {
          if (outcome === 'retry_success') return <Tag color="blue">重试成功</Tag>;
          if (outcome === 'canceled') return <Tag color="default">499 取消</Tag>;
          return <Tag color="red">最终失败</Tag>;
        },
      },
      {
        title: '尝试 / 状态码链路',
        key: 'chain',
        width: 210,
        render: (_: unknown, rec) => (
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 font-mono text-xs text-slate-500">{rec.attempts}次</span>
            {rec.statusChain.map((s, idx) => (
              <span key={`${rec.routeKey}-s-${idx}`} className="inline-flex items-center gap-0.5">
                {idx > 0 && <span className="text-slate-300">→</span>}
                <Tag color={statusTagColor(s)} className="!mr-0 !px-1.5 text-[11px] leading-4">
                  {s || 'ERR'}
                </Tag>
              </span>
            ))}
          </div>
        ),
      },
      {
        title: '来源',
        key: 'origin',
        width: 160,
        render: (_: unknown, rec) => (
          <div className="text-xs">
            <div className="text-slate-700">
              {rec.provider} · {rec.agent}
            </div>
            {rec.providerAccount && (
              <div className="truncate text-[11px] text-slate-400">{rec.providerAccount}</div>
            )}
          </div>
        ),
      },
      {
        title: '耗时',
        dataIndex: 'durationMs',
        key: 'durationMs',
        width: 85,
        align: 'right',
        render: (ms: number) => (
          <span className="font-mono text-xs text-slate-600 tabular-nums">{formatDurationMs(ms)}</span>
        ),
      },
      {
        title: '错误摘要',
        dataIndex: 'errorMessage',
        key: 'errorMessage',
        ellipsis: true,
        render: (msg: string, rec) => (
          <Tooltip title={msg || rec.errorType || '无错误信息'}>
            <span className="text-xs text-slate-500">
              {rec.errorType ? `[${rec.errorType}] ` : ''}
              {msg || '—'}
            </span>
          </Tooltip>
        ),
      },
    ],
    []
  );

  const overview = data?.overview;
  const detail = data?.selectedModel ?? null;

  return (
    <div className="min-h-screen bg-slate-50 py-5 px-3 md:px-6">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-sm">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-medium text-teal-700">
                <Activity size={13} />
                Agent Metric · Magpie 网关实时日志
              </span>
            </div>
            <Title level={3} className="!mb-0 !mt-1 !text-slate-900">
              模型稳定性大盘
            </Title>
            <Text type="secondary" className="text-xs">
              按网关路由链还原每次逻辑请求与重试过程，对比各模型的最终成功率、首试成功率、重试成功率与失败率
            </Text>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <Button
              icon={<RefreshCw size={14} className={loading ? 'animate-spin' : ''} />}
              onClick={() => setRefreshTick((t) => t + 1)}
              loading={loading}
            >
              刷新数据
            </Button>
            {data?.meta && (
              <span className="text-[11px] text-slate-400 tabular-nums">
                日志更新：{formatLocalTime(data.meta.fileMtimeIso)} · 原始 {data.meta.rawLineCount.toLocaleString()} 行
              </span>
            )}
          </div>
        </header>

        <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-3">
            <Segmented
              options={RANGE_OPTIONS}
              value={range}
              onChange={(val) => setRange(val as StabilityTimeRange)}
            />
            <Select
              allowClear
              placeholder="全部 Provider"
              className="min-w-[140px]"
              value={provider}
              onChange={(v) => setProvider(v)}
              options={(data?.filters.providers ?? []).map((p) => ({ label: p, value: p }))}
            />
            <Select
              allowClear
              placeholder="全部 Agent"
              className="min-w-[130px]"
              value={agent}
              onChange={(v) => setAgent(v)}
              options={(data?.filters.agents ?? []).map((a) => ({ label: a, value: a }))}
            />
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
            <Tooltip title="499 (agent_canceled) 通常是用户中断或客户端取消，默认排除出稳定性分母">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <Switch size="small" checked={excludeCanceled} onChange={setExcludeCanceled} />
                <span>排除 499 取消</span>
              </label>
            </Tooltip>

            <Tooltip title="reported 为客户端事后上报的历史用量（仅含 200 成功、不含失败与重试），默认关闭以免拉高成功率">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <Switch size="small" checked={includeReported} onChange={setIncludeReported} />
                <span>包含 Reported 上报</span>
              </label>
            </Tooltip>
          </div>
        </section>

        {includeReported && (
          <Alert
            type="info"
            showIcon
            title="已包含客户端 Reported 上报数据"
            description="Cursor 等客户端事后上报的用量仅包含成功记录、不包含失败与重试链路，可能使部分模型的成功率偏高；关闭上方开关即可还原纯 Magpie 网关真实稳定性口径。"
          />
        )}

        {errorMsg && (
          <Alert
            type="error"
            showIcon
            title="无法加载 Magpie 稳定性数据"
            description={errorMsg}
            action={
              <Button size="small" onClick={() => setRefreshTick((t) => t + 1)}>
                重试
              </Button>
            }
          />
        )}

        <Spin spinning={loading && !data} tip="正在解析 Magpie 日志…">
          {!loading && data && data.models.length === 0 ? (
            <Card className="rounded-2xl border-slate-200/80 shadow-sm">
              <Empty description="当前时间窗口或筛选条件下暂无模型请求记录，请尝试切换更长时间范围（如 30天 / 全部历史）或清除筛选" />
            </Card>
          ) : (
            <div className="space-y-5">
              {overview && (
                <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <Card size="small" className="rounded-2xl border-slate-200/80 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>有效逻辑请求</span>
                      <Activity size={15} className="text-teal-600" />
                    </div>
                    <div className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
                      {overview.effectiveRequests.toLocaleString()}
                    </div>
                    <div className="mt-1 text-xs text-slate-400 tabular-nums">
                      {overview.modelCount} 个模型 · {overview.totalAttempts.toLocaleString()} 次尝试
                      {overview.canceledCount > 0 ? ` · 499 ${overview.canceledCount}` : ''}
                    </div>
                  </Card>

                  <Card size="small" className="rounded-2xl border-slate-200/80 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>综合最终成功率</span>
                      <CheckCircle2 size={15} className="text-emerald-600" />
                    </div>
                    <div
                      className={`mt-2 text-2xl font-bold tabular-nums ${toneTextClass(
                        getSuccessRateTone(overview.successRate)
                      )}`}
                    >
                      {formatPercent(overview.successRate)}
                    </div>
                    <div className="mt-1 text-xs text-slate-400 tabular-nums">
                      首试成功率 {formatPercent(overview.firstSuccessRate)} ({overview.firstSuccessCount.toLocaleString()})
                    </div>
                  </Card>

                  <Card size="small" className="rounded-2xl border-slate-200/80 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>综合重试成功率</span>
                      <RotateCcw size={15} className="text-sky-600" />
                    </div>
                    <div
                      className={`mt-2 text-2xl font-bold tabular-nums ${toneTextClass(
                        getRetrySuccessTone(overview.retrySuccessRate)
                      )}`}
                    >
                      {formatPercent(overview.retrySuccessRate)}
                    </div>
                    <div className="mt-1 text-xs text-slate-400 tabular-nums">
                      重试成功 {overview.retrySuccessCount.toLocaleString()} / 触发重试 {overview.retriedCount.toLocaleString()}
                    </div>
                  </Card>

                  <Card size="small" className="rounded-2xl border-slate-200/80 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>综合最终失败率</span>
                      <XCircle size={15} className="text-rose-500" />
                    </div>
                    <div
                      className={`mt-2 text-2xl font-bold tabular-nums ${toneTextClass(
                        getFailureRateTone(overview.failureRate)
                      )}`}
                    >
                      {formatPercent(overview.failureRate)}
                    </div>
                    <div className="mt-1 text-xs text-slate-400 tabular-nums">
                      失败 {(overview.directFailedCount + overview.retryFailedCount).toLocaleString()} 次 · 均值{' '}
                      {overview.avgAttempts.toFixed(2)}x 尝试
                    </div>
                  </Card>

                  <Card size="small" className="rounded-2xl border-slate-200/80 shadow-sm">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>稳定性风险关注</span>
                      <ShieldAlert size={15} className="text-amber-500" />
                    </div>
                    <div className="mt-2 space-y-1.5 text-xs">
                      {overview.mostUnstableModel ? (
                        <button
                          type="button"
                          onClick={() => handleSelectModel(overview.mostUnstableModel!.model, true)}
                          className="flex w-full items-center justify-between rounded-lg bg-rose-50/70 px-2 py-1 text-left transition hover:bg-rose-100/70 cursor-pointer"
                        >
                          <span className="truncate font-mono font-medium text-rose-800">
                            {overview.mostUnstableModel.model}
                          </span>
                          <span className="ml-2 shrink-0 font-semibold text-rose-600 tabular-nums">
                            失败 {formatPercent(overview.mostUnstableModel.failureRate)}
                          </span>
                        </button>
                      ) : (
                        <div className="text-slate-400">当前无失败模型</div>
                      )}
                      {overview.highestRetryModel && (
                        <button
                          type="button"
                          onClick={() => handleSelectModel(overview.highestRetryModel!.model, true)}
                          className="flex w-full items-center justify-between rounded-lg bg-amber-50/80 px-2 py-1 text-left transition hover:bg-amber-100/70 cursor-pointer"
                        >
                          <span className="truncate font-mono font-medium text-amber-900">
                            {overview.highestRetryModel.model}
                          </span>
                          <span className="ml-2 shrink-0 font-semibold text-amber-700 tabular-nums">
                            重试 {formatPercent(overview.highestRetryModel.retryTriggerRate)}
                          </span>
                        </button>
                      )}
                    </div>
                  </Card>
                </section>
              )}

              {data && data.models.length > 0 && (
                <section className="space-y-4">
                  <Card
                    className="rounded-2xl border-slate-200/80 shadow-sm"
                    title={
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-base font-semibold text-slate-800">
                          各模型稳定性结构对比（首试成功 / 重试成功 / 重试失败 / 直接失败）
                        </span>
                        <span className="text-xs font-normal text-slate-400">
                          共 {filteredModels.length} 个模型
                        </span>
                      </div>
                    }
                  >
                    <ModelStabilityStackBar
                      models={filteredModels}
                      selectedModelName={activeModelName}
                      includeCanceled={!excludeCanceled}
                      onSelectModel={(m) => handleSelectModel(m, false)}
                    />
                  </Card>

                  <Card
                    className="rounded-2xl border-slate-200/80 shadow-sm"
                    title={
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="text-base font-semibold text-slate-800">
                          全模型稳定性指标明细表
                        </span>
                        <Input.Search
                          allowClear
                          placeholder="搜索模型 / Provider / Agent"
                          className="max-w-[260px]"
                          value={modelSearch}
                          onChange={(e) => setModelSearch(e.target.value)}
                        />
                      </div>
                    }
                  >
                    <Table<ModelStabilityMetrics>
                      rowKey="model"
                      size="small"
                      columns={modelColumns}
                      dataSource={filteredModels}
                      pagination={filteredModels.length > 15 ? { pageSize: 15 } : false}
                      scroll={{ x: 1080 }}
                      onRow={(record) => ({
                        onClick: () => handleSelectModel(record.model, false),
                        className:
                          record.model === activeModelName
                            ? 'bg-teal-50/70 cursor-pointer'
                            : 'cursor-pointer',
                      })}
                    />
                  </Card>
                </section>
              )}

              {detail && (
                <section ref={detailSectionRef} className="space-y-4 pt-1">
                  <div className="rounded-2xl border border-teal-200/80 bg-white p-4 shadow-sm">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-medium uppercase tracking-wide text-teal-700">
                          单模型深度视角
                        </div>
                        <Title level={4} className="!mb-0 !mt-0.5 font-mono !text-slate-900">
                          {detail.model}
                        </Title>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(data?.models ?? []).map((m) => {
                          const active = m.model === detail.model;
                          return (
                            <button
                              key={m.model}
                              type="button"
                              onClick={() => handleSelectModel(m.model, false)}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition cursor-pointer ${
                                active
                                  ? 'border-teal-600 bg-teal-600 text-white shadow-sm'
                                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-300 hover:bg-teal-50/60'
                              }`}
                            >
                              <span className="font-mono">{m.model}</span>
                              <span
                                className={`tabular-nums ${
                                  active ? 'text-teal-100' : toneTextClass(getSuccessRateTone(m.successRate))
                                }`}
                              >
                                {formatPercent(m.successRate)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
                      <div className="rounded-xl bg-slate-50 px-3 py-2">
                        <div className="text-[11px] text-slate-500">有效请求</div>
                        <div className="mt-0.5 text-base font-bold text-slate-800 tabular-nums">
                          {detail.metrics.effectiveRequests.toLocaleString()}
                        </div>
                      </div>
                      <div className="rounded-xl bg-emerald-50/70 px-3 py-2">
                        <div className="text-[11px] text-emerald-700">最终成功率</div>
                        <div className="mt-0.5 text-base font-bold text-emerald-700 tabular-nums">
                          {formatPercent(detail.metrics.successRate)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50 px-3 py-2">
                        <div className="text-[11px] text-slate-500">首试成功率</div>
                        <div className="mt-0.5 text-base font-bold text-slate-800 tabular-nums">
                          {formatPercent(detail.metrics.firstSuccessRate)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-sky-50/70 px-3 py-2">
                        <div className="text-[11px] text-sky-700">重试成功率</div>
                        <div className="mt-0.5 text-base font-bold text-sky-700 tabular-nums">
                          {formatPercent(detail.metrics.retrySuccessRate)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-rose-50/70 px-3 py-2">
                        <div className="text-[11px] text-rose-700">最终失败率</div>
                        <div className="mt-0.5 text-base font-bold text-rose-600 tabular-nums">
                          {formatPercent(detail.metrics.failureRate)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50 px-3 py-2">
                        <div className="text-[11px] text-slate-500">平均尝试</div>
                        <div className="mt-0.5 text-base font-bold text-slate-800 tabular-nums">
                          {detail.metrics.avgAttempts.toFixed(2)}x
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50 px-3 py-2">
                        <div className="text-[11px] text-slate-500">P50 / P95 耗时</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-slate-800 tabular-nums">
                          {formatDurationMs(detail.metrics.p50Ms)} / {formatDurationMs(detail.metrics.p95Ms)}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50 px-3 py-2">
                        <div className="text-[11px] text-slate-500">P50 TTFT / 499</div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-slate-800 tabular-nums">
                          {formatDurationMs(detail.metrics.p50TtftMs)} / {detail.metrics.canceledCount}
                        </div>
                      </div>
                    </div>
                  </div>

                  <Card
                    className="rounded-2xl border-slate-200/80 shadow-sm"
                    title={
                      <span className="text-base font-semibold text-slate-800">
                        {detail.model} — 成功率 / 重试成功率 / 失败率趋势
                      </span>
                    }
                  >
                    <ModelTrendChart
                      trend={detail.trend}
                      granularity={data?.meta.bucketGranularity ?? 'day'}
                      modelName={detail.model}
                    />
                  </Card>

                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    <Card
                      className="rounded-2xl border-slate-200/80 shadow-sm lg:col-span-5"
                      title={
                        <span className="text-base font-semibold text-slate-800">
                          尝试次数与重试结果分布
                        </span>
                      }
                    >
                      <div className="space-y-3">
                        {detail.retryDistribution.map((bucket) => {
                          const totalBase = Math.max(detail.metrics.effectiveRequests, 1);
                          const ratio = (bucket.total / totalBase) * 100;
                          const okPct = bucket.total > 0 ? (bucket.successCount / bucket.total) * 100 : 0;
                          const failPct = bucket.total > 0 ? (bucket.failedCount / bucket.total) * 100 : 0;
                          const cancelPct = bucket.total > 0 ? (bucket.canceledCount / bucket.total) * 100 : 0;
                          return (
                            <div key={bucket.triesLabel} className="space-y-1">
                              <div className="flex items-center justify-between text-xs tabular-nums">
                                <span className="font-medium text-slate-700">
                                  {bucket.triesLabel}尝试
                                </span>
                                <span className="text-slate-500">
                                  总计 <strong className="text-slate-800">{bucket.total}</strong> ({ratio.toFixed(1)}%) ·{' '}
                                  <span className="text-emerald-700">成功 {bucket.successCount}</span> ·{' '}
                                  <span className="text-rose-600">失败 {bucket.failedCount}</span>
                                  {bucket.canceledCount > 0 && (
                                    <>
                                      {' '}· <span className="text-slate-400">取消 {bucket.canceledCount}</span>
                                    </>
                                  )}
                                </span>
                              </div>
                              <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                                {okPct > 0 && (
                                  <div className="h-full bg-emerald-500" style={{ width: `${okPct}%` }} />
                                )}
                                {failPct > 0 && (
                                  <div className="h-full bg-rose-500" style={{ width: `${failPct}%` }} />
                                )}
                                {cancelPct > 0 && (
                                  <div className="h-full bg-slate-300" style={{ width: `${cancelPct}%` }} />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </Card>

                    <Card
                      className="rounded-2xl border-slate-200/80 shadow-sm lg:col-span-7"
                      title={
                        <div className="flex items-center gap-2">
                          <AlertTriangle size={16} className="text-rose-500" />
                          <span className="text-base font-semibold text-slate-800">
                            最终失败原因归因（Top 10）
                          </span>
                        </div>
                      }
                    >
                      {detail.errorBreakdown.length === 0 ? (
                        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该模型在当前窗口内无失败记录" />
                      ) : (
                        <Table<ErrorBreakdownItem>
                          rowKey="key"
                          size="small"
                          columns={errorColumns}
                          dataSource={detail.errorBreakdown}
                          pagination={false}
                          scroll={{ x: 520 }}
                        />
                      )}
                    </Card>
                  </div>

                  <Card
                    className="rounded-2xl border-slate-200/80 shadow-sm"
                    title={
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-base font-semibold text-slate-800">
                          {detail.model} — 近期失败与重试链路明细（最新 50 条）
                        </span>
                        <span className="text-xs font-normal text-slate-400">
                          含重试成功与最终失败请求，可追溯状态码跳转链
                        </span>
                      </div>
                    }
                  >
                    {detail.recentIncidents.length === 0 ? (
                      <Empty
                        image={Empty.PRESENTED_IMAGE_SIMPLE}
                        description="该模型在当前窗口内全部一次成功，无重试或失败链路"
                      />
                    ) : (
                      <Table<RecentIncidentItem>
                        rowKey={(rec) => `${rec.routeKey}-${rec.time}`}
                        size="small"
                        columns={incidentColumns}
                        dataSource={detail.recentIncidents}
                        pagination={{ pageSize: 10, showSizeChanger: false }}
                        scroll={{ x: 860 }}
                      />
                    )}
                  </Card>
                </section>
              )}
            </div>
          )}
        </Spin>
      </div>
    </div>
  );
}
