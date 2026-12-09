import type { ProviderSnapshot, UsageWindow } from '../../domain/usage.js';
import type { UsageProvider } from '../../ports/usage-provider.js';
import type { ProviderDependencies } from '../registry.js';
import { asDate, asNumber, asString, isObject, parseJsonObject } from '../shared.js';

const QUOTA_URL = 'https://api.z.ai/api/monitor/usage/quota/limit';

const TYPE_LABELS: Record<string, string> = {
  TOKENS_LIMIT: 'Tokens',
  TIME_LIMIT: 'MCP calls',
  CREDIT_LIMIT: 'Credits',
};

/** z.ai window unit codes, in minutes. */
const UNIT_MINUTES: Record<number, number> = { 1: 1440, 3: 60, 5: 1, 6: 10080 };

export class ZaiProvider implements UsageProvider {
  readonly id = 'zai' as const;

  constructor(private readonly deps: ProviderDependencies) {}

  async fetch(): Promise<ProviderSnapshot> {
    const apiKey = await this.deps.secrets.lookup('zai-api-key');
    if (!apiKey) throw new Error('z.ai API key missing. Add it in Settings.');

    const response = await this.deps.http.send({
      method: 'GET',
      url: QUOTA_URL,
      headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
    });
    if (response.status !== 200) throw new Error(`z.ai quota request failed: HTTP ${response.status}`);

    const body = parseJsonObject(response.body, 'z.ai quota');
    if (body['success'] === false || !isObject(body['data'])) {
      throw new Error(`z.ai quota request failed: ${asString(body['msg']) ?? 'unexpected response'}`);
    }
    const data = body['data'];
    const limits = Array.isArray(data['limits']) ? data['limits'].filter(isObject) : [];
    const plan = asString(data['planName']) ?? asString(data['plan']) ?? asString(data['level']);

    const windows = limits.flatMap((limit): UsageWindow[] => {
      const type = asString(limit['type']) ?? 'UNKNOWN';
      const percent = asNumber(limit['percentage']);
      if (percent === null) return [];
      const unit = asNumber(limit['unit']);
      const number = asNumber(limit['number']);
      const span = windowSpan(unit, number);
      const label = TYPE_LABELS[type] ?? type;
      const used = asNumber(limit['currentValue']);
      const total = asNumber(limit['usage']);
      return [
        {
          id: `${type}:${unit ?? ''}:${number ?? ''}`,
          label: span ? `${label} (${span})` : label,
          usedPercent: percent,
          resetsAt: asDate(limit['nextResetTime']),
          ...(used !== null && total !== null ? { detail: `${formatCount(used)} / ${formatCount(total)}` } : {}),
        },
      ];
    });

    return { provider: this.id, status: 'ok', fetchedAt: this.deps.clock(), windows, ...(plan ? { plan } : {}) };
  }
}

function windowSpan(unit: number | null, number: number | null): string | null {
  const unitMinutes = unit === null ? undefined : UNIT_MINUTES[unit];
  if (unitMinutes === undefined || number === null) return null;
  const minutes = unitMinutes * number;
  if (minutes % 10080 === 0) return `${minutes / 10080}w`;
  if (minutes % 1440 === 0) return `${minutes / 1440}d`;
  if (minutes % 60 === 0) return `${minutes / 60}h`;
  return `${minutes}m`;
}

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}
