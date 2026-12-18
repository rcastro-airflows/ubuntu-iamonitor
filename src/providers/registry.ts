import { AntigravityProvider } from './antigravity/antigravity-provider.js';
import { ClaudeProvider } from './claude/claude-provider.js';
import { CodexProvider } from './codex/codex-provider.js';
import { CursorProvider } from './cursor/cursor-provider.js';
import { ZaiProvider } from './zai/zai-provider.js';
import type { ProviderId } from '../domain/usage.js';
import type { HmacSha1 } from '../crypto/pbkdf2.js';
import type { CommandRunner } from '../ports/command-runner.js';
import type { CursorDesktopStore } from '../ports/cursor-desktop-store.js';
import type { FileReader } from '../ports/file-reader.js';
import type { HttpClient } from '../ports/http-client.js';
import type { SecretStore } from '../ports/secret-store.js';
import type { UsageProvider } from '../ports/usage-provider.js';

export interface ProviderDependencies {
  readonly http: HttpClient;
  readonly files: FileReader;
  readonly clock: () => Date;
  readonly secrets: SecretStore;
  readonly cursorDesktop: CursorDesktopStore;
  readonly hmacSha1: HmacSha1;
  readonly commands: CommandRunner;
}

type ProviderFactory = (deps: ProviderDependencies) => UsageProvider;

const FACTORIES: Partial<Record<ProviderId, ProviderFactory>> = {
  claude: (deps) => new ClaudeProvider(deps),
  cursor: (deps) => new CursorProvider(deps),
  zai: (deps) => new ZaiProvider(deps),
  antigravity: (deps) => new AntigravityProvider(deps),
  codex: (deps) => new CodexProvider(deps),
};

const KNOWN_IDS: readonly ProviderId[] = ['claude', 'cursor', 'zai', 'antigravity', 'codex'];

function isProviderId(value: string): value is ProviderId {
  return (KNOWN_IDS as readonly string[]).includes(value);
}

/** Builds the enabled providers in the configured order, skipping unknown or unimplemented ids. */
export function createProviders(enabledIds: readonly string[], deps: ProviderDependencies): UsageProvider[] {
  return enabledIds.filter(isProviderId).flatMap((id) => {
    const factory = FACTORIES[id];
    return factory ? [factory(deps)] : [];
  });
}
