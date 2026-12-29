import type {
  MagpieStabilityQuery,
  MagpieStabilityResponse,
} from '../types/magpie-stability';

export async function fetchMagpieStability(
  query: MagpieStabilityQuery,
  signal?: AbortSignal
): Promise<MagpieStabilityResponse> {
  const params = new URLSearchParams();
  params.set('range', query.range);
  if (query.provider) params.set('provider', query.provider);
  if (query.agent) params.set('agent', query.agent);
  if (query.model) params.set('model', query.model);
  if (query.includeCanceled) params.set('includeCanceled', '1');
  if (query.includeReported) params.set('includeReported', '1');

  const response = await fetch(`/api/magpie/stability?${params.toString()}`, {
    signal,
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    let message = `请求失败 (HTTP ${response.status})`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload?.error) message = payload.error;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }

  return (await response.json()) as MagpieStabilityResponse;
}

export function formatPercent(rate: number | null | undefined, digits = 1): string {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return '—';
  return `${(rate * 100).toFixed(digits)}%`;
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms) || ms <= 0) return '—';
  if (ms >= 60_000) {
    return `${(ms / 60_000).toFixed(1)}m`;
  }
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(2)}s`;
  }
  return `${Math.round(ms)}ms`;
}

export function formatLocalTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}:${ss}`;
}

export type MetricTone = 'good' | 'warn' | 'bad' | 'neutral';

export function getSuccessRateTone(rate: number | null | undefined): MetricTone {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return 'neutral';
  if (rate >= 0.95) return 'good';
  if (rate >= 0.85) return 'warn';
  return 'bad';
}

export function getRetrySuccessTone(rate: number | null | undefined): MetricTone {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return 'neutral';
  if (rate >= 0.7) return 'good';
  if (rate >= 0.45) return 'warn';
  return 'bad';
}

export function getFailureRateTone(rate: number | null | undefined): MetricTone {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return 'neutral';
  if (rate <= 0.03) return 'good';
  if (rate <= 0.12) return 'warn';
  return 'bad';
}

export function toneTextClass(tone: MetricTone): string {
  switch (tone) {
    case 'good':
      return 'text-emerald-700';
    case 'warn':
      return 'text-amber-600';
    case 'bad':
      return 'text-rose-600';
    default:
      return 'text-slate-500';
  }
}

export function toneBadgeClass(tone: MetricTone): string {
  switch (tone) {
    case 'good':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'warn':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'bad':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-50 text-slate-500 border-slate-200';
  }
}
