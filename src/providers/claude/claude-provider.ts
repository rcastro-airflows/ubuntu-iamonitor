import type { ProviderSnapshot, UsageWindow } from '../../domain/usage.js';
import type { UsageProvider } from '../../ports/usage-provider.js';
import type { ProviderDependencies } from '../registry.js';
import { asDate, asNumber, asString, isObject, parseJsonObject, type Json } from '../shared.js';

/** Written and refreshed by Claude Code. Read-only here: refreshing it ourselves could invalidate Claude Code's session. */
export const CLAUDE_CREDENTIALS_PATH = '~/.claude/.credentials.json';
const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';

const LIMIT_LABELS: Record<string, string> = {
  session: 'Session (5h)',
  weekly_all: 'Weekly',
  weekly_scoped: 'Weekly',
};

const LEGACY_WINDOWS: readonly (readonly [string, string])[] = [
  ['five_hour', 'Session (5h)'],
  ['seven_day', 'Weekly'],
  ['seven_day_sonnet', 'Weekly · Sonnet'],
  ['seven_day_opus', 'Weekly · Opus'],
];

interface ClaudeCredentials {
  readonly accessToken: string;
  readonly expiresAt: number | null;
  readonly plan: string | null;
}

export class ClaudeProvider implements UsageProvider {
  readonly id = 'claude' as const;

  constructor(private readonly deps: ProviderDependencies) {}

  async fetch(): Promise<ProviderSnapshot> {
    const credentials = await this.readCredentials();
    if (credentials.expiresAt !== null && credentials.expiresAt <= this.deps.clock().getTime()) {
      throw new Error('Claude token expired. Run any `claude` command to refresh it.');
    }

    const response = await this.deps.http.send({
      method: 'GET',
      url: USAGE_URL,
      headers: {
        Authorization: `Bearer ${credentials.accessToken}`,
        Accept: 'application/json',
        'anthropic-beta': 'oauth-2025-04-20',
        'User-Agent': 'claude-code/2.1.0',
      },
    });
    if (response.status !== 200) throw new Error(`Claude usage request failed: HTTP ${response.status}`);

    const body = parseJsonObject(response.body, 'Claude usage');
    const windows = Array.isArray(body['limits']) ? parseLimits(body['limits']) : parseLegacyWindows(body);
    return {
      provider: this.id,
      status: 'ok',
      fetchedAt: this.deps.clock(),
      windows,
      ...(credentials.plan ? { plan: credentials.plan } : {}),
    };
  }

  private async readCredentials(): Promise<ClaudeCredentials> {
    const text = await this.deps.files.readText(CLAUDE_CREDENTIALS_PATH);
    const oauth = text === null ? null : parseJsonObject(text, 'Claude credentials')['claudeAiOauth'];
    const accessToken = isObject(oauth) ? asString(oauth['accessToken']) : null;
    if (!isObject(oauth) || accessToken === null) {
      throw new Error('Claude Code credentials not found. Log in with `claude` first.');
    }
    return { accessToken, expiresAt: asNumber(oauth['expiresAt']), plan: asString(oauth['subscriptionType']) };
  }
}

function parseLimits(limits: unknown[]): UsageWindow[] {
  return limits.filter(isObject).flatMap((limit): UsageWindow[] => {
    const kind = asString(limit['kind']);
    const percent = asNumber(limit['percent_precise']) ?? asNumber(limit['percent']);
    if (kind === null || percent === null) return [];
    const model = scopeModelName(limit['scope']);
    return [
      {
        id: model ? `${kind}:${model}` : kind,
        label: [LIMIT_LABELS[kind] ?? kind, model].filter(Boolean).join(' · '),
        usedPercent: percent,
        resetsAt: asDate(limit['resets_at']),
      },
    ];
  });
}

function scopeModelName(scope: unknown): string | null {
  if (!isObject(scope) || !isObject(scope['model'])) return null;
  return asString(scope['model']['display_name']) ?? asString(scope['model']['id']);
}

function parseLegacyWindows(body: Json): UsageWindow[] {
  return LEGACY_WINDOWS.flatMap(([key, label]): UsageWindow[] => {
    const window = body[key];
    if (!isObject(window)) return [];
    const percent = asNumber(window['utilization_precise']) ?? asNumber(window['utilization']);
    if (percent === null) return [];
    return [{ id: key, label, usedPercent: percent, resetsAt: asDate(window['resets_at']) }];
  });
}
