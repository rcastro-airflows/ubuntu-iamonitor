import type { ProviderSnapshot } from '../domain/usage.js';
import type { UsageProvider } from '../ports/usage-provider.js';

export interface RefreshOptions {
  readonly timeoutMs: number;
  readonly clock?: () => Date;
}

/**
 * Fetches every provider concurrently. A provider that rejects or exceeds the
 * timeout yields an error snapshot; the others are unaffected.
 */
export async function refreshAll(
  providers: readonly UsageProvider[],
  { timeoutMs, clock = () => new Date() }: RefreshOptions,
): Promise<ProviderSnapshot[]> {
  return Promise.all(
    providers.map(async (provider): Promise<ProviderSnapshot> => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out after ${timeoutMs} ms`)), timeoutMs);
      });
      try {
        return await Promise.race([provider.fetch(), timeout]);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { provider: provider.id, status: 'error', fetchedAt: clock(), message };
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }),
  );
}
