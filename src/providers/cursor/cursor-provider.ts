import type { ProviderSnapshot, UsageWindow } from '../../domain/usage.js';
import type { UsageProvider } from '../../ports/usage-provider.js';
import type { ProviderDependencies } from '../registry.js';
import { asDate, asNumber, asString, isObject, parseJsonObject, type Json } from '../shared.js';
import { decryptDesktopValue, isEncryptedDesktopValue, readJwtClaims, sessionCookie, type JwtClaims } from './cursor-token.js';

/** Written by `cursor-agent login`; plain JSON with `accessToken`. */
export const CURSOR_CLI_AUTH_PATH = '~/.config/cursor/auth.json';
const USAGE_URL = 'https://cursor.com/api/usage-summary';
/** Tokens closer than this to expiry are treated as expired. */
const EXPIRY_MARGIN_MS = 60_000;

const PLAN_NAMES: Record<string, string> = { free: 'Free', pro: 'Pro', pro_plus: 'Pro+', ultra: 'Ultra', business: 'Business' };

interface UsableToken {
  readonly token: string;
  readonly claims: JwtClaims;
}

export class CursorProvider implements UsageProvider {
  readonly id = 'cursor' as const;

  constructor(private readonly deps: ProviderDependencies) {}

  async fetch(): Promise<ProviderSnapshot> {
    const credential = (await this.desktopToken()) ?? (await this.cliToken());
    if (credential === null) {
      throw new Error('Cursor credentials not found. Log in to the Cursor app or run `cursor-agent login`.');
    }

    const response = await this.deps.http.send({
      method: 'GET',
      url: USAGE_URL,
      headers: { Accept: 'application/json', Cookie: sessionCookie(credential.token, credential.claims) },
    });
    if (response.status !== 200) throw new Error(`Cursor usage request failed: HTTP ${response.status}`);

    const body = parseJsonObject(response.body, 'Cursor usage');
    const membership = asString(body['membershipType']);
    const plan = membership ? (PLAN_NAMES[membership] ?? membership) : null;
    return {
      provider: this.id,
      status: 'ok',
      fetchedAt: this.deps.clock(),
      windows: parseWindows(body),
      ...(plan ? { plan } : {}),
    };
  }

  /** The desktop app keeps its token fresh; any failure here falls through to the CLI token. */
  private async desktopToken(): Promise<UsableToken | null> {
    try {
      const value = await this.deps.cursorDesktop.readAccessToken();
      if (value === null) return null;
      if (!isEncryptedDesktopValue(value)) return this.usable(value);
      const password = await this.deps.cursorDesktop.readKeyringPassword();
      if (password === null) return null;
      return this.usable(decryptDesktopValue(value, password, this.deps.hmacSha1));
    } catch {
      return null;
    }
  }

  private async cliToken(): Promise<UsableToken | null> {
    try {
      const text = await this.deps.files.readText(CURSOR_CLI_AUTH_PATH);
      if (text === null) return null;
      const token = asString(parseJsonObject(text, 'Cursor CLI auth')['accessToken']);
      return token === null ? null : this.usable(token);
    } catch {
      return null;
    }
  }

  private usable(token: string): UsableToken | null {
    const claims = readJwtClaims(token);
    if (claims === null) return null;
    if (claims.expiresAt !== null && claims.expiresAt.getTime() - EXPIRY_MARGIN_MS <= this.deps.clock().getTime()) return null;
    return { token, claims };
  }
}

function parseWindows(body: Json): UsageWindow[] {
  const resetsAt = asDate(body['billingCycleEnd']);
  const individual = isObject(body['individualUsage']) ? body['individualUsage'] : {};
  const plan = isObject(individual['plan']) ? individual['plan'] : {};
  const onDemand = isObject(individual['onDemand']) ? individual['onDemand'] : {};
  const windows: UsageWindow[] = [];

  const used = asNumber(plan['used']);
  const limit = asNumber(plan['limit']);
  const total = asNumber(plan['totalPercentUsed']) ?? (used !== null && limit ? (used / limit) * 100 : null);
  if (total !== null) {
    const bonus = isObject(plan['breakdown']) ? asNumber(plan['breakdown']['bonus']) : null;
    const detail =
      used !== null && limit !== null ? `${dollars(used)} / ${dollars(limit)}${bonus ? ` + ${dollars(bonus)} bonus` : ''}` : null;
    // The billing-cycle total is Cursor's real limit; "Named models" at 100% only restricts manual model choice.
    windows.push({ id: 'total', label: 'Included usage', usedPercent: total, resetsAt, ...(detail ? { detail } : {}), primary: true });
  }

  const auto = asNumber(plan['autoPercentUsed']);
  if (auto !== null) windows.push({ id: 'auto', label: 'Auto model', usedPercent: auto, resetsAt });
  const api = asNumber(plan['apiPercentUsed']);
  if (api !== null) windows.push({ id: 'api', label: 'Named models', usedPercent: api, resetsAt });

  const demandUsed = asNumber(onDemand['used']);
  const demandLimit = asNumber(onDemand['limit']);
  if (onDemand['enabled'] === true && demandUsed !== null && demandLimit) {
    windows.push({
      id: 'on-demand',
      label: 'On-demand',
      usedPercent: (demandUsed / demandLimit) * 100,
      resetsAt,
      detail: `${dollars(demandUsed)} / ${dollars(demandLimit)}`,
    });
  }
  return windows;
}

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
