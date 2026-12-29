import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  ErrorBreakdownItem,
  MagpieStabilityQuery,
  MagpieStabilityResponse,
  ModelDetailReport,
  ModelStabilityMetrics,
  RecentIncidentItem,
  RetryDistributionItem,
  StabilityOverviewMetrics,
  StabilityTimeRange,
  StabilityTrendPoint,
} from '../src/types/magpie-stability.js';

export class MagpieDataNotFoundError extends Error {
  readonly code = 'MAGPIE_DATA_NOT_FOUND';

  constructor(filePath: string) {
    super(`未找到 Magpie 使用日志文件：${filePath}`);
    this.name = 'MagpieDataNotFoundError';
  }
}

interface RawUsageRow {
  t?: string;
  agent?: string;
  provider?: string;
  model?: string;
  providerAccount?: string;
  status?: number;
  err?: string | null;
  err_type?: string | null;
  source?: string | null;
  route_id?: number | string | null;
  handed_on?: boolean | null;
  tries?: number | null;
  ms?: number | null;
  ttft_ms?: number | null;
}

type LogicalOutcome =
  | 'first_success'
  | 'retry_success'
  | 'retry_failed'
  | 'direct_failed'
  | 'canceled';

interface LogicalRequest {
  routeKey: string;
  timeIso: string;
  timestampMs: number;
  model: string;
  provider: string;
  providerAccount: string;
  agent: string;
  isReported: boolean;
  attempts: number;
  retried: boolean;
  outcome: LogicalOutcome;
  finalStatus: number;
  statusChain: number[];
  durationMs: number;
  ttftMs: number | null;
  errorType: string;
  errorMessage: string;
}

interface ParsedUsageCache {
  cacheKey: string;
  sourcePath: string;
  fileMtimeIso: string;
  rawLineCount: number;
  malformedLineCount: number;
  excludedProbeCount: number;
  logicalRequests: LogicalRequest[];
}

let cachedUsage: ParsedUsageCache | null = null;

function getUsageFilePath(): string {
  return process.env.MAGPIE_USAGE_PATH?.trim() || path.join(os.homedir(), '.config', 'magpie', 'usage.jsonl');
}

function truncateText(value: string, maxLen = 240): string {
  const cleaned = value.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1)}…`;
}

function inferErrorType(status: number, errType: string | null | undefined, errMsg: string): string {
  if (errType && errType.trim()) return errType.trim();
  if (status === 499) return 'agent_canceled';
  if (status === 529) return 'overloaded_529';
  if (status === 502) return 'bad_gateway_502';
  if (status === 503) return 'service_unavailable_503';
  if (status === 429) return 'rate_limit_429';
  if (status === 200 && errMsg) return 'stream_error_200';
  if (status >= 500) return `server_error_${status}`;
  if (status >= 400) return `client_error_${status}`;
  return 'unknown_error';
}

function buildLogicalRequest(routeKey: string, group: RawUsageRow[], isReported: boolean): LogicalRequest | null {
  if (group.length === 0) return null;

  // Prefer the last row that was not handed_on as the final attempt; fallback to last row
  let finalRow = group[group.length - 1];
  for (let i = group.length - 1; i >= 0; i -= 1) {
    if (group[i].handed_on !== true) {
      finalRow = group[i];
      break;
    }
  }

  const model = (finalRow.model || group.find((r) => r.model)?.model || '').trim();
  if (!model) return null;

  let timeIso = finalRow.t || '';
  let timestampMs = Date.parse(timeIso);
  if (Number.isNaN(timestampMs)) {
    const validRow = group.find((r) => r.t && !Number.isNaN(Date.parse(r.t)));
    if (!validRow || !validRow.t) return null;
    timeIso = validRow.t;
    timestampMs = Date.parse(timeIso);
  }

  const maxTriesField = group.reduce((acc, r) => {
    const n = typeof r.tries === 'number' && Number.isFinite(r.tries) && r.tries > 0 ? Math.floor(r.tries) : 1;
    return Math.max(acc, n);
  }, 1);
  const attempts = Math.max(group.length, maxTriesField);
  const hasHandedOn = group.some((r) => r.handed_on === true);
  const retried = !isReported && (attempts > 1 || hasHandedOn);

  const finalStatus = typeof finalRow.status === 'number' ? finalRow.status : 0;
  const finalErr = typeof finalRow.err === 'string' && finalRow.err.trim() ? finalRow.err.trim() : '';
  const finalErrType = typeof finalRow.err_type === 'string' && finalRow.err_type.trim() ? finalRow.err_type.trim() : '';

  const isCanceled = !isReported && (finalStatus === 499 || finalErrType === 'agent_canceled');
  const isSuccess = isReported || (!isCanceled && finalStatus === 200 && !finalErr);

  let outcome: LogicalOutcome;
  if (isCanceled) {
    outcome = 'canceled';
  } else if (isSuccess) {
    outcome = retried ? 'retry_success' : 'first_success';
  } else {
    outcome = retried ? 'retry_failed' : 'direct_failed';
  }

  let errorMessage = finalErr;
  if (!errorMessage) {
    for (let i = group.length - 1; i >= 0; i -= 1) {
      const candidate = group[i].err;
      if (typeof candidate === 'string' && candidate.trim()) {
        errorMessage = candidate.trim();
        break;
      }
    }
  }

  let errorType = finalErrType;
  if (!errorType && !isSuccess) {
    for (let i = group.length - 1; i >= 0; i -= 1) {
      const candidate = group[i].err_type;
      if (typeof candidate === 'string' && candidate.trim()) {
        errorType = candidate.trim();
        break;
      }
    }
    errorType = inferErrorType(finalStatus, errorType, errorMessage);
  }

  const durationMs = typeof finalRow.ms === 'number' && Number.isFinite(finalRow.ms) && finalRow.ms > 0
    ? Math.round(finalRow.ms)
    : 0;
  const ttftMs = typeof finalRow.ttft_ms === 'number' && Number.isFinite(finalRow.ttft_ms) && finalRow.ttft_ms > 0
    ? Math.round(finalRow.ttft_ms)
    : null;

  return {
    routeKey,
    timeIso,
    timestampMs,
    model,
    provider: (finalRow.provider || 'unknown').trim() || 'unknown',
    providerAccount: (finalRow.providerAccount || '').trim(),
    agent: (finalRow.agent || 'unknown').trim() || 'unknown',
    isReported,
    attempts,
    retried,
    outcome,
    finalStatus,
    statusChain: group.map((r) => (typeof r.status === 'number' ? r.status : 0)),
    durationMs,
    ttftMs,
    errorType,
    errorMessage: errorMessage ? truncateText(errorMessage, 240) : '',
  };
}

function loadParsedUsage(): ParsedUsageCache {
  const filePath = getUsageFilePath();
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      throw new MagpieDataNotFoundError(filePath);
    }
    throw err;
  }

  const cacheKey = `${filePath}|${stat.mtimeMs}|${stat.size}`;
  if (cachedUsage && cachedUsage.cacheKey === cacheKey) {
    return cachedUsage;
  }

  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split(/\r?\n/);

  let rawLineCount = 0;
  let malformedLineCount = 0;
  let excludedProbeCount = 0;

  const gatewayGroups = new Map<string, RawUsageRow[]>();
  const logicalRequests: LogicalRequest[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    rawLineCount += 1;

    let row: RawUsageRow;
    try {
      row = JSON.parse(line) as RawUsageRow;
    } catch {
      malformedLineCount += 1;
      continue;
    }

    const source = (row.source || '').trim();
    const model = (row.model || '').trim();
    if (source === 'probe' || source === 'search' || !model) {
      excludedProbeCount += 1;
      continue;
    }

    if (source === 'reported') {
      const req = buildLogicalRequest(`reported:${i}`, [row], true);
      if (req) logicalRequests.push(req);
      continue;
    }

    const routeKey = row.route_id !== undefined && row.route_id !== null && String(row.route_id).trim() !== ''
      ? `rid:${row.route_id}`
      : `single:${i}`;

    const existing = gatewayGroups.get(routeKey);
    if (existing) {
      existing.push(row);
    } else {
      gatewayGroups.set(routeKey, [row]);
    }
  }

  for (const [routeKey, group] of gatewayGroups.entries()) {
    const req = buildLogicalRequest(routeKey, group, false);
    if (req) logicalRequests.push(req);
  }

  logicalRequests.sort((a, b) => a.timestampMs - b.timestampMs);

  cachedUsage = {
    cacheKey,
    sourcePath: filePath,
    fileMtimeIso: stat.mtime.toISOString(),
    rawLineCount,
    malformedLineCount,
    excludedProbeCount,
    logicalRequests,
  };

  return cachedUsage;
}

function getRangeCutoffMs(range: StabilityTimeRange, nowMs: number): number | null {
  switch (range) {
    case '24h':
      return nowMs - 24 * 60 * 60 * 1000;
    case '7d':
      return nowMs - 7 * 24 * 60 * 60 * 1000;
    case '30d':
      return nowMs - 30 * 24 * 60 * 60 * 1000;
    case 'all':
    default:
      return null;
  }
}

function computePercentile(values: number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

interface CounterAccumulator {
  totalRequests: number;
  firstSuccessCount: number;
  retrySuccessCount: number;
  retryFailedCount: number;
  directFailedCount: number;
  canceledCount: number;
  retryCanceledCount: number;
  totalAttempts: number;
  reportedCount: number;
  durations: number[];
  ttfts: number[];
  providers: Set<string>;
  agents: Set<string>;
}

function createAccumulator(): CounterAccumulator {
  return {
    totalRequests: 0,
    firstSuccessCount: 0,
    retrySuccessCount: 0,
    retryFailedCount: 0,
    directFailedCount: 0,
    canceledCount: 0,
    retryCanceledCount: 0,
    totalAttempts: 0,
    reportedCount: 0,
    durations: [],
    ttfts: [],
    providers: new Set(),
    agents: new Set(),
  };
}

function accumulate(acc: CounterAccumulator, req: LogicalRequest): void {
  acc.totalRequests += 1;
  acc.totalAttempts += req.attempts;
  acc.providers.add(req.provider);
  acc.agents.add(req.agent);
  if (req.isReported) acc.reportedCount += 1;
  if (req.durationMs > 0) acc.durations.push(req.durationMs);
  if (req.ttftMs !== null && req.ttftMs > 0) acc.ttfts.push(req.ttftMs);

  switch (req.outcome) {
    case 'first_success':
      acc.firstSuccessCount += 1;
      break;
    case 'retry_success':
      acc.retrySuccessCount += 1;
      break;
    case 'retry_failed':
      acc.retryFailedCount += 1;
      break;
    case 'direct_failed':
      acc.directFailedCount += 1;
      break;
    case 'canceled':
      acc.canceledCount += 1;
      if (req.retried) acc.retryCanceledCount += 1;
      break;
  }
}

function finalizeModelMetrics(model: string, acc: CounterAccumulator, includeCanceled: boolean): ModelStabilityMetrics {
  const effectiveRequests = includeCanceled ? acc.totalRequests : acc.totalRequests - acc.canceledCount;
  const successCount = acc.firstSuccessCount + acc.retrySuccessCount;
  const failedCount = acc.directFailedCount + acc.retryFailedCount;
  const retriedCount = includeCanceled
    ? acc.retrySuccessCount + acc.retryFailedCount + acc.retryCanceledCount
    : acc.retrySuccessCount + acc.retryFailedCount;

  return {
    model,
    providers: Array.from(acc.providers).sort(),
    agents: Array.from(acc.agents).sort(),
    totalRequests: acc.totalRequests,
    effectiveRequests,
    firstSuccessCount: acc.firstSuccessCount,
    retrySuccessCount: acc.retrySuccessCount,
    retryFailedCount: acc.retryFailedCount,
    directFailedCount: acc.directFailedCount,
    canceledCount: acc.canceledCount,
    retriedCount,
    totalAttempts: acc.totalAttempts,
    successRate: effectiveRequests > 0 ? successCount / effectiveRequests : 0,
    firstSuccessRate: effectiveRequests > 0 ? acc.firstSuccessCount / effectiveRequests : 0,
    retrySuccessRate: retriedCount > 0 ? acc.retrySuccessCount / retriedCount : null,
    failureRate: effectiveRequests > 0 ? failedCount / effectiveRequests : 0,
    retryTriggerRate: effectiveRequests > 0 ? retriedCount / effectiveRequests : 0,
    avgAttempts: acc.totalRequests > 0 ? acc.totalAttempts / acc.totalRequests : 0,
    p50Ms: computePercentile(acc.durations, 0.5),
    p95Ms: computePercentile(acc.durations, 0.95),
    p50TtftMs: computePercentile(acc.ttfts, 0.5),
    reportedOnly: acc.totalRequests > 0 && acc.reportedCount === acc.totalRequests,
  };
}

function formatBucketKey(timestampMs: number, granularity: 'hour' | 'day'): { bucket: string; label: string } {
  const d = new Date(timestampMs);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  if (granularity === 'hour') {
    const hh = String(d.getHours()).padStart(2, '0');
    return {
      bucket: `${yyyy}-${mm}-${dd} ${hh}:00`,
      label: `${mm}-${dd} ${hh}:00`,
    };
  }
  return {
    bucket: `${yyyy}-${mm}-${dd}`,
    label: `${mm}-${dd}`,
  };
}

function buildModelDetail(
  modelMetrics: ModelStabilityMetrics,
  requests: LogicalRequest[],
  includeCanceled: boolean,
  granularity: 'hour' | 'day'
): ModelDetailReport {
  // 1. Trend buckets
  const bucketMap = new Map<string, { label: string; acc: CounterAccumulator }>();
  for (const req of requests) {
    const { bucket, label } = formatBucketKey(req.timestampMs, granularity);
    let entry = bucketMap.get(bucket);
    if (!entry) {
      entry = { label, acc: createAccumulator() };
      bucketMap.set(bucket, entry);
    }
    accumulate(entry.acc, req);
  }

  const trend: StabilityTrendPoint[] = Array.from(bucketMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bucket, { label, acc }]) => {
      const effectiveRequests = includeCanceled ? acc.totalRequests : acc.totalRequests - acc.canceledCount;
      const successCount = acc.firstSuccessCount + acc.retrySuccessCount;
      const failedCount = acc.directFailedCount + acc.retryFailedCount;
      const retriedCount = includeCanceled
        ? acc.retrySuccessCount + acc.retryFailedCount + acc.retryCanceledCount
        : acc.retrySuccessCount + acc.retryFailedCount;

      return {
        bucket,
        label,
        effectiveRequests,
        firstSuccessCount: acc.firstSuccessCount,
        retrySuccessCount: acc.retrySuccessCount,
        failedCount,
        retriedCount,
        canceledCount: acc.canceledCount,
        successRate: effectiveRequests > 0 ? successCount / effectiveRequests : 0,
        retrySuccessRate: retriedCount > 0 ? acc.retrySuccessCount / retriedCount : null,
        failureRate: effectiveRequests > 0 ? failedCount / effectiveRequests : 0,
      };
    })
    .filter((point) => point.effectiveRequests > 0);

  // 2. Retry distribution
  const retryBuckets: Record<RetryDistributionItem['triesLabel'], RetryDistributionItem> = {
    '1次': { triesLabel: '1次', total: 0, successCount: 0, failedCount: 0, canceledCount: 0 },
    '2次': { triesLabel: '2次', total: 0, successCount: 0, failedCount: 0, canceledCount: 0 },
    '3次': { triesLabel: '3次', total: 0, successCount: 0, failedCount: 0, canceledCount: 0 },
    '4次+': { triesLabel: '4次+', total: 0, successCount: 0, failedCount: 0, canceledCount: 0 },
  };

  for (const req of requests) {
    if (!includeCanceled && req.outcome === 'canceled') continue;
    const label: RetryDistributionItem['triesLabel'] =
      req.attempts <= 1 ? '1次' : req.attempts === 2 ? '2次' : req.attempts === 3 ? '3次' : '4次+';
    const item = retryBuckets[label];
    item.total += 1;
    if (req.outcome === 'first_success' || req.outcome === 'retry_success') {
      item.successCount += 1;
    } else if (req.outcome === 'canceled') {
      item.canceledCount += 1;
    } else {
      item.failedCount += 1;
    }
  }

  const retryDistribution: RetryDistributionItem[] = [
    retryBuckets['1次'],
    retryBuckets['2次'],
    retryBuckets['3次'],
    retryBuckets['4次+'],
  ];

  // 3. Error breakdown (failed logical requests)
  const failedRequests = requests.filter((r) => r.outcome === 'direct_failed' || r.outcome === 'retry_failed');
  const errMap = new Map<string, { status: number; errorType: string; count: number; sampleMessage: string }>();
  for (const req of failedRequests) {
    const key = `${req.finalStatus}|${req.errorType || 'unknown_error'}`;
    const existing = errMap.get(key);
    if (existing) {
      existing.count += 1;
      if (!existing.sampleMessage && req.errorMessage) {
        existing.sampleMessage = req.errorMessage;
      }
    } else {
      errMap.set(key, {
        status: req.finalStatus,
        errorType: req.errorType || 'unknown_error',
        count: 1,
        sampleMessage: req.errorMessage || '',
      });
    }
  }

  const totalFailed = failedRequests.length;
  const errorBreakdown: ErrorBreakdownItem[] = Array.from(errMap.entries())
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 10)
    .map(([key, item]) => ({
      key,
      status: item.status,
      errorType: item.errorType,
      count: item.count,
      ratio: totalFailed > 0 ? item.count / totalFailed : 0,
      sampleMessage: item.sampleMessage,
    }));

  // 4. Recent incidents (failed or retried; include canceled only when includeCanceled=true or retried)
  const recentIncidents: RecentIncidentItem[] = requests
    .filter((r) => {
      if (r.outcome === 'first_success') return false;
      if (r.outcome === 'canceled' && !includeCanceled && !r.retried) return false;
      return true;
    })
    .sort((a, b) => b.timestampMs - a.timestampMs)
    .slice(0, 50)
    .map((r) => ({
      routeKey: r.routeKey,
      time: r.timeIso,
      model: r.model,
      provider: r.provider,
      providerAccount: r.providerAccount,
      agent: r.agent,
      attempts: r.attempts,
      statusChain: r.statusChain,
      outcome: r.outcome === 'retry_success' ? 'retry_success' : r.outcome === 'canceled' ? 'canceled' : 'failed',
      durationMs: r.durationMs,
      errorType: r.errorType,
      errorMessage: r.errorMessage,
    }));

  return {
    model: modelMetrics.model,
    metrics: modelMetrics,
    trend,
    retryDistribution,
    errorBreakdown,
    recentIncidents,
  };
}

export function getMagpieStabilityReport(query: MagpieStabilityQuery): MagpieStabilityResponse {
  const parsed = loadParsedUsage();
  const nowMs = Date.now();
  const cutoffMs = getRangeCutoffMs(query.range, nowMs);
  const granularity: 'hour' | 'day' = query.range === '24h' ? 'hour' : 'day';

  let excludedReportedCount = 0;
  const availableProviders = new Set<string>();
  const availableAgents = new Set<string>();

  // First pass: apply range + includeReported to collect filter options
  const inRangeRequests: LogicalRequest[] = [];
  for (const req of parsed.logicalRequests) {
    if (cutoffMs !== null && req.timestampMs < cutoffMs) continue;
    if (req.isReported && !query.includeReported) {
      excludedReportedCount += 1;
      continue;
    }
    availableProviders.add(req.provider);
    availableAgents.add(req.agent);
    inRangeRequests.push(req);
  }

  // Second pass: apply provider + agent filters
  const filteredRequests = inRangeRequests.filter((req) => {
    if (query.provider && req.provider !== query.provider) return false;
    if (query.agent && req.agent !== query.agent) return false;
    return true;
  });

  const globalAcc = createAccumulator();
  const perModelAcc = new Map<string, CounterAccumulator>();
  const perModelReqs = new Map<string, LogicalRequest[]>();

  for (const req of filteredRequests) {
    accumulate(globalAcc, req);

    let mAcc = perModelAcc.get(req.model);
    if (!mAcc) {
      mAcc = createAccumulator();
      perModelAcc.set(req.model, mAcc);
    }
    accumulate(mAcc, req);

    let mList = perModelReqs.get(req.model);
    if (!mList) {
      mList = [];
      perModelReqs.set(req.model, mList);
    }
    mList.push(req);
  }

  const models: ModelStabilityMetrics[] = Array.from(perModelAcc.entries())
    .map(([model, acc]) => finalizeModelMetrics(model, acc, query.includeCanceled))
    .sort((a, b) => b.effectiveRequests - a.effectiveRequests || b.totalRequests - a.totalRequests);

  const globalMetrics = finalizeModelMetrics('__all__', globalAcc, query.includeCanceled);

  const gatewayModels = models.filter((m) => !m.reportedOnly && m.effectiveRequests > 0);
  const significantModels = gatewayModels.filter((m) => m.effectiveRequests >= 10);
  const unstableCandidates = significantModels.length > 0 ? significantModels : gatewayModels;
  const mostUnstable = [...unstableCandidates]
    .filter((m) => m.failureRate > 0)
    .sort((a, b) => b.failureRate - a.failureRate || b.effectiveRequests - a.effectiveRequests)[0];

  const highestRetry = [...unstableCandidates]
    .filter((m) => m.retriedCount > 0)
    .sort((a, b) => b.retryTriggerRate - a.retryTriggerRate || b.retriedCount - a.retriedCount)[0];

  const overview: StabilityOverviewMetrics = {
    modelCount: models.length,
    totalRequests: globalMetrics.totalRequests,
    effectiveRequests: globalMetrics.effectiveRequests,
    firstSuccessCount: globalMetrics.firstSuccessCount,
    retrySuccessCount: globalMetrics.retrySuccessCount,
    retryFailedCount: globalMetrics.retryFailedCount,
    directFailedCount: globalMetrics.directFailedCount,
    canceledCount: globalMetrics.canceledCount,
    retriedCount: globalMetrics.retriedCount,
    totalAttempts: globalMetrics.totalAttempts,
    successRate: globalMetrics.successRate,
    firstSuccessRate: globalMetrics.firstSuccessRate,
    retrySuccessRate: globalMetrics.retrySuccessRate,
    failureRate: globalMetrics.failureRate,
    retryTriggerRate: globalMetrics.retryTriggerRate,
    avgAttempts: globalMetrics.avgAttempts,
    mostUnstableModel: mostUnstable
      ? {
          model: mostUnstable.model,
          failureRate: mostUnstable.failureRate,
          effectiveRequests: mostUnstable.effectiveRequests,
        }
      : null,
    highestRetryModel: highestRetry
      ? {
          model: highestRetry.model,
          retryTriggerRate: highestRetry.retryTriggerRate,
          retriedCount: highestRetry.retriedCount,
          avgAttempts: highestRetry.avgAttempts,
        }
      : null,
  };

  let selectedMetrics: ModelStabilityMetrics | undefined;
  if (query.model) {
    selectedMetrics = models.find((m) => m.model === query.model);
  }
  if (!selectedMetrics && models.length > 0) {
    selectedMetrics = models[0];
  }

  const selectedModel = selectedMetrics
    ? buildModelDetail(
        selectedMetrics,
        perModelReqs.get(selectedMetrics.model) || [],
        query.includeCanceled,
        granularity
      )
    : null;

  return {
    meta: {
      sourcePath: parsed.sourcePath,
      fileMtimeIso: parsed.fileMtimeIso,
      generatedAtIso: new Date(nowMs).toISOString(),
      rawLineCount: parsed.rawLineCount,
      malformedLineCount: parsed.malformedLineCount,
      filteredLogicalRequests: filteredRequests.length,
      excludedProbeCount: parsed.excludedProbeCount,
      excludedReportedCount,
      range: query.range,
      bucketGranularity: granularity,
    },
    filters: {
      providers: Array.from(availableProviders).sort(),
      agents: Array.from(availableAgents).sort(),
      models: models.map((m) => m.model),
    },
    overview,
    models,
    selectedModel,
  };
}
