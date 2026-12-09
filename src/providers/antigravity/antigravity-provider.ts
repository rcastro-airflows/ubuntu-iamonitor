import type { ProviderSnapshot, UsageWindow } from '../../domain/usage.js';
import type { UsageProvider } from '../../ports/usage-provider.js';
import type { ProviderDependencies } from '../registry.js';
import { asDate, asNumber, asString, isObject, parseJsonObject, type Json } from '../shared.js';
import { findLanguageServers } from './discovery.js';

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
    const servers = await findLanguageServers(this.deps.commands, this.deps.files);
    if (servers.length === 0) throw new Error('Antigravity is not running. Open it to read quotas.');

    for (const server of servers) {
      for (const port of server.ports) {
        const status = await this.tryPort(port, server.csrfToken);
        if (status !== null) return this.snapshot(status);
      }
    }
    throw new Error('Antigravity language server did not answer');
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
