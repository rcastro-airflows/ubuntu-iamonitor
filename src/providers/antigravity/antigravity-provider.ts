import type { ProviderSnapshot, UsageWindow } from '../../domain/usage.js';
import type { UsageProvider } from '../../ports/usage-provider.js';
import type { ProviderDependencies } from '../registry.js';
import { asDate, asNumber, asString, isObject, parseJsonObject, type Json } from '../shared.js';
import { findLanguageServers } from './discovery.js';

/** Antigravity CLI quota report; works whether or not `agy` is open (about 1.8 s, 0.6 s CPU). */
const AGY_USAGE_COMMAND: readonly string[] = ['agy', 'usage', '--json'];
const RPC_PATH = '/exa.language_server_pb.LanguageServerService/GetUserStatus';
const REQUEST_BODY = JSON.stringify({
  metadata: { ideName: 'antigravity', extensionName: 'antigravity', ideVersion: 'unknown', locale: 'en' },
});

export interface AntigravityOptions {
  /** Upper bound per port, so one silent port cannot consume the whole provider timeout. */
  readonly portTimeoutMs: number;
}

export class AntigravityProvider implements UsageProvider {
  readonly id = 'antigravity' as const;

  constructor(
    private readonly deps: ProviderDependencies,
    private readonly options: AntigravityOptions = { portTimeoutMs: 3000 },
  ) {}

  async fetch(): Promise<ProviderSnapshot> {
    const fromCli = await this.readAgyUsage();
    if (fromCli !== null) return fromCli;

    // The editor's language server exposes its CSRF token on the command line; the `agy` CLI does not.
    const servers = await findLanguageServers(this.deps.commands, this.deps.files);
    if (servers.length === 0) {
      throw new Error('Antigravity quota unavailable. Install the `agy` CLI or open the Antigravity editor.');
    }

    for (const server of servers) {
      for (const port of server.ports) {
        const status = await this.tryPort(port, server.csrfToken);
        if (status !== null) return this.snapshot(status);
      }
    }
    throw new Error('Antigravity language server did not answer');
  }

  /** Returns null when the CLI is missing or its report is unusable, so the editor path can try instead. */
  private async readAgyUsage(): Promise<ProviderSnapshot | null> {
    let report: Json;
    try {
      report = parseJsonObject(await this.deps.commands.run(AGY_USAGE_COMMAND), 'agy usage');
    } catch {
      return null;
    }
    const command = isObject(report['command']) ? report['command'] : {};
    const data = isObject(command['data']) ? command['data'] : {};
    if (asString(report['status']) !== 'SUCCESS' || !Array.isArray(data['groups'])) return null;

    const windows = data['groups'].filter(isObject).flatMap((group): UsageWindow[] => {
      const groupName = asString(group['name']) ?? 'Models';
      const buckets = Array.isArray(group['buckets']) ? group['buckets'].filter(isObject) : [];
      return buckets.flatMap((bucket): UsageWindow[] => {
        const remaining = asNumber(bucket['remaining_fraction']);
        if (remaining === null) return [];
        const window = asString(bucket['window']);
        return [
          {
            id: asString(bucket['id']) ?? groupName,
            label: window ? `${groupName} · ${window.charAt(0).toUpperCase()}${window.slice(1)}` : groupName,
            usedPercent: (1 - remaining) * 100,
            resetsAt: asDate(bucket['reset_time']),
          },
        ];
      });
    });
    return { provider: this.id, status: 'ok', fetchedAt: this.deps.clock(), windows };
  }

  /** Each server listens on several ports, some HTTPS-only or unrelated; failures move on to the next port. */
  private async tryPort(port: number, csrfToken: string): Promise<Json | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), this.options.portTimeoutMs);
    });
    try {
      return await Promise.race([this.requestStatus(port, csrfToken), timeout]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async requestStatus(port: number, csrfToken: string): Promise<Json | null> {
    try {
      const response = await this.deps.http.send({
        method: 'POST',
        url: `http://127.0.0.1:${port}${RPC_PATH}`,
        headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'X-Codeium-Csrf-Token': csrfToken },
        body: REQUEST_BODY,
      });
      if (response.status !== 200) return null;
      const userStatus = parseJsonObject(response.body, 'Antigravity status')['userStatus'];
      return isObject(userStatus) ? userStatus : null;
    } catch {
      return null;
    }
  }

  private snapshot(userStatus: Json): ProviderSnapshot {
    const tier = isObject(userStatus['userTier']) ? asString(userStatus['userTier']['name']) : null;
    const planStatus = isObject(userStatus['planStatus']) ? userStatus['planStatus'] : {};
    const planInfo = isObject(planStatus['planInfo']) ? planStatus['planInfo'] : {};
    const plan = tier ?? asString(planInfo['planName']);

    const modelData = isObject(userStatus['cascadeModelConfigData']) ? userStatus['cascadeModelConfigData'] : {};
    const configs = Array.isArray(modelData['clientModelConfigs']) ? modelData['clientModelConfigs'].filter(isObject) : [];
    const windows = configs.flatMap((config): UsageWindow[] => {
      const quota = config['quotaInfo'];
      if (!isObject(quota) || Object.keys(quota).length === 0) return [];
      // Protobuf JSON omits zero values: a quota without remainingFraction has nothing left.
      const remaining = asNumber(quota['remainingFraction']) ?? 0;
      const label = asString(config['label']) ?? 'Model';
      const model = isObject(config['modelOrAlias']) ? asString(config['modelOrAlias']['model']) : null;
      return [
        {
          id: model && model !== 'MODEL_UNSPECIFIED' ? model : label,
          label,
          usedPercent: (1 - remaining) * 100,
          resetsAt: asDate(quota['resetTime']),
        },
      ];
    });

    return { provider: this.id, status: 'ok', fetchedAt: this.deps.clock(), windows, ...(plan ? { plan } : {}) };
  }
}
