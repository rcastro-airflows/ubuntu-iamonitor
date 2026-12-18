import type { ProviderSnapshot, UsageWindow } from '../../domain/usage.js';
import type { UsageProvider } from '../../ports/usage-provider.js';
import type { ProviderDependencies } from '../registry.js';
import { asNumber, asString, isObject, parseJsonObject, type Json } from '../shared.js';

/** Written and refreshed by the Codex CLI and the ChatGPT desktop app. Read-only here, like the Claude login. */
export const CODEX_AUTH_PATH = '~/.codex/auth.json';
const USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage';

const WINDOW_KEYS: readonly (readonly [string, string])[] = [
  ['primary_window', 'primary'],
  ['secondary_window', 'secondary'],
];

interface CodexCredentials {
  readonly accessToken: string;
  readonly accountId: string | null;
}

export class CodexProvider implements UsageProvider {
  readonly id = 'codex' as const;

  constructor(private readonly deps: ProviderDependencies) {}

  async fetch(): Promise<ProviderSnapshot> {
    const credentials = await this.readCredentials();
    const response = await this.deps.http.send({
      method: 'GET',
      url: USAGE_URL,
      headers: {
        Authorization: `Bearer ${credentials.accessToken}`,
        ...(credentials.accountId ? { 'ChatGPT-Account-Id': credentials.accountId } : {}),
        Accept: 'application/json',
        'User-Agent': 'codex-cli',
      },
    });
    if (response.status === 401) throw new Error('Codex token expired. Open Codex to refresh it.');
    if (response.status !== 200) throw new Error(`Codex usage request failed: HTTP ${response.status}`);

    const body = parseJsonObject(response.body, 'Codex usage');
    const rateLimit = isObject(body['rate_limit']) ? body['rate_limit'] : {};
    const windows = WINDOW_KEYS.flatMap(([key, id]) => parseWindow(rateLimit[key], id));
    const plan = asString(body['plan_type']);
    return { provider: this.id, status: 'ok', fetchedAt: this.deps.clock(), ...(plan ? { plan } : {}), windows };
  }

  private async readCredentials(): Promise<CodexCredentials> {
    const text = await this.deps.files.readText(CODEX_AUTH_PATH);
    const tokens = text === null ? null : parseJsonObject(text, 'Codex credentials')['tokens'];
    const accessToken = isObject(tokens) ? asString(tokens['access_token']) : null;
    if (!isObject(tokens) || accessToken === null) {
      throw new Error('Codex credentials not found. Log in with Codex first.');
    }
    return { accessToken, accountId: asString(tokens['account_id']) };
  }
}

function parseWindow(window: Json[string], id: string): UsageWindow[] {
  if (!isObject(window)) return [];
  const usedPercent = asNumber(window['used_percent']);
  if (usedPercent === null) return [];
  const resetAt = asNumber(window['reset_at']);
  return [
    {
      id,
      label: windowLabel(asNumber(window['limit_window_seconds'])),
      usedPercent,
      resetsAt: resetAt === null ? null : new Date(resetAt * 1000),
    },
  ];
}

function windowLabel(seconds: number | null): string {
  if (seconds === null) return 'Usage';
  const hours = Math.round(seconds / 3600);
  if (hours === 168) return 'Weekly';
  if (hours < 48) return `Session (${hours}h)`;
  return `Usage (${Math.round(hours / 24)}d)`;
}
