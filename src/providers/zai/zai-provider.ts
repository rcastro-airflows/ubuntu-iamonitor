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

/**
 * z.ai window unit codes. Unit 5 is a month: observed live on the Lite plan with
 * `number: 1` and a reset two weeks ahead, so it cannot be a minute.
 */
const UNIT_SUFFIX: Record<number, string> = { 1: 'd', 3: 'h', 5: 'mo', 6: 'w' };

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
  const suffix = unit === null ? undefined : UNIT_SUFFIX[unit];
  if (suffix === undefined || number === null) return null;
  return `${number}${suffix}`;
}

function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}
