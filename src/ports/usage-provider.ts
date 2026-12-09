import type { ProviderId, ProviderSnapshot } from '../domain/usage.js';

/** Driven port: one implementation per AI service. */
export interface UsageProvider {
  readonly id: ProviderId;
  /** Resolves with a snapshot. May reject; the refresh service converts rejections into error snapshots. */
  fetch(): Promise<ProviderSnapshot>;
}
