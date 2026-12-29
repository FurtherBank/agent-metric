export type StabilityTimeRange = '24h' | '7d' | '30d' | 'all';

export interface MagpieStabilityQuery {
  range: StabilityTimeRange;
  provider?: string;
  agent?: string;
  includeCanceled: boolean;
  includeReported: boolean;
  model?: string;
}

export interface ModelStabilityMetrics {
  model: string;
  providers: string[];
  agents: string[];
  totalRequests: number;
  effectiveRequests: number;
  firstSuccessCount: number;
  retrySuccessCount: number;
  retryFailedCount: number;
  directFailedCount: number;
  canceledCount: number;
  retriedCount: number;
  totalAttempts: number;
  successRate: number;
  firstSuccessRate: number;
  retrySuccessRate: number | null;
  failureRate: number;
  retryTriggerRate: number;
  avgAttempts: number;
  p50Ms: number | null;
  p95Ms: number | null;
  p50TtftMs: number | null;
  reportedOnly: boolean;
}

export interface StabilityOverviewMetrics {
  modelCount: number;
  totalRequests: number;
  effectiveRequests: number;
  firstSuccessCount: number;
  retrySuccessCount: number;
  retryFailedCount: number;
  directFailedCount: number;
  canceledCount: number;
  retriedCount: number;
  totalAttempts: number;
  successRate: number;
  firstSuccessRate: number;
  retrySuccessRate: number | null;
  failureRate: number;
  retryTriggerRate: number;
  avgAttempts: number;
  mostUnstableModel: {
    model: string;
    failureRate: number;
    effectiveRequests: number;
  } | null;
  highestRetryModel: {
    model: string;
    retryTriggerRate: number;
    retriedCount: number;
    avgAttempts: number;
  } | null;
}

export interface StabilityTrendPoint {
  bucket: string;
  label: string;
  effectiveRequests: number;
  firstSuccessCount: number;
  retrySuccessCount: number;
  failedCount: number;
  retriedCount: number;
  canceledCount: number;
  successRate: number;
  retrySuccessRate: number | null;
  failureRate: number;
}

export interface ErrorBreakdownItem {
  key: string;
  status: number;
  errorType: string;
  count: number;
  ratio: number;
  sampleMessage: string;
}

export interface RetryDistributionItem {
  triesLabel: '1次' | '2次' | '3次' | '4次+';
  total: number;
  successCount: number;
  failedCount: number;
  canceledCount: number;
}

export interface RecentIncidentItem {
  routeKey: string;
  time: string;
  model: string;
  provider: string;
  providerAccount: string;
  agent: string;
  attempts: number;
  statusChain: number[];
  outcome: 'retry_success' | 'failed' | 'canceled';
  durationMs: number;
  errorType: string;
  errorMessage: string;
}

export interface ModelDetailReport {
  model: string;
  metrics: ModelStabilityMetrics;
  trend: StabilityTrendPoint[];
  retryDistribution: RetryDistributionItem[];
  errorBreakdown: ErrorBreakdownItem[];
  recentIncidents: RecentIncidentItem[];
}

export interface MagpieStabilityMeta {
  sourcePath: string;
  fileMtimeIso: string;
  generatedAtIso: string;
  rawLineCount: number;
  malformedLineCount: number;
  filteredLogicalRequests: number;
  excludedProbeCount: number;
  excludedReportedCount: number;
  range: StabilityTimeRange;
  bucketGranularity: 'hour' | 'day';
}

export interface MagpieStabilityFilters {
  providers: string[];
  agents: string[];
  models: string[];
}

export interface MagpieStabilityResponse {
  meta: MagpieStabilityMeta;
  filters: MagpieStabilityFilters;
  overview: StabilityOverviewMetrics;
  models: ModelStabilityMetrics[];
  selectedModel: ModelDetailReport | null;
}
