import Gio from 'gi://Gio';
import Secret from 'gi://Secret';
import type { SecretKey, SecretStore } from '../ports/secret-store.js';

Gio._promisify(Secret, 'password_lookup', 'password_lookup_finish');
Gio._promisify(Secret, 'password_store', 'password_store_finish');
Gio._promisify(Secret, 'password_clear', 'password_clear_finish');

// GJS accepts an attribute map here; the generated typings declare an array instead.
const ATTRIBUTES = { key: Secret.SchemaAttributeType.STRING } as unknown as unknown[];
const SCHEMA = new Secret.Schema('org.gnome.shell.extensions.ai-quota-monitor', Secret.SchemaFlags.NONE, ATTRIBUTES);

const LABELS: Record<SecretKey, string> = {
  'zai-api-key': 'AI Quota Monitor: z.ai API key',
};

/** Stores user-provided secrets in the default GNOME keyring collection. */
export class LibsecretStore implements SecretStore {
  async lookup(key: SecretKey): Promise<string | null> {
    return (await Secret.password_lookup(SCHEMA, { key }, null)) ?? null;
  }

  async store(key: SecretKey, value: string): Promise<void> {
    await Secret.password_store(SCHEMA, { key }, Secret.COLLECTION_DEFAULT, LABELS[key], value, null);
  }

  async clear(key: SecretKey): Promise<void> {
    await Secret.password_clear(SCHEMA, { key }, null);
  }
}
