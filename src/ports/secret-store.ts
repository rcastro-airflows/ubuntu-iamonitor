/** Driven port for user-provided secrets (API keys). Implemented with libsecret in GNOME. */
export type SecretKey = 'zai-api-key';

export interface SecretStore {
  lookup(key: SecretKey): Promise<string | null>;
  store(key: SecretKey, value: string): Promise<void>;
  clear(key: SecretKey): Promise<void>;
}
