import express from 'express';
import cors from 'cors';
import { getMagpieStabilityReport, MagpieDataNotFoundError } from './magpie-stability.js';
import type { StabilityTimeRange } from '../src/types/magpie-stability.js';

const app = express();
app.use(cors());
app.use(express.json());

const VALID_RANGES = new Set<StabilityTimeRange>(['24h', '7d', '30d', 'all']);

function parseBoolParam(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const v = raw.trim().toLowerCase();
  return v === '1' || v === 'true';
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/magpie/stability', (req, res) => {
  const rawRange =
    typeof req.query.range === 'string' && req.query.range.trim() !== ''
      ? req.query.range.trim()
      : '30d';

  if (!VALID_RANGES.has(rawRange as StabilityTimeRange)) {
    res.status(400).json({
      error: `无效的 range 参数 "${rawRange}"，仅支持 24h / 7d / 30d / all`,
      code: 'INVALID_RANGE',
    });
    return;
  }

  const provider =
    typeof req.query.provider === 'string' && req.query.provider.trim() !== ''
      ? req.query.provider.trim()
      : undefined;
  const agent =
    typeof req.query.agent === 'string' && req.query.agent.trim() !== ''
      ? req.query.agent.trim()
      : undefined;
  const model =
    typeof req.query.model === 'string' && req.query.model.trim() !== ''
      ? req.query.model.trim()
      : undefined;

  try {
    const report = getMagpieStabilityReport({
      range: rawRange as StabilityTimeRange,
      provider,
      agent,
      model,
      includeCanceled: parseBoolParam(req.query.includeCanceled),
      includeReported: parseBoolParam(req.query.includeReported),
    });
    res.json(report);
  } catch (err) {
    if (err instanceof MagpieDataNotFoundError) {
      res.status(404).json({
        error: err.message,
        code: err.code,
      });
      return;
    }
    const message = err instanceof Error ? err.message : '读取 Magpie 稳定性数据失败';
    console.error('[Error] /api/magpie/stability failed:', err);
    res.status(500).json({
      error: message,
      code: 'MAGPIE_STABILITY_ERROR',
    });
  }
});

const port = Number(process.env.PORT) || 3002;
const host = process.env.HOST?.trim() || '127.0.0.1';

app.listen(port, host, () => {
  console.log(`Agent Metric API running on http://${host}:${port}`);
});
