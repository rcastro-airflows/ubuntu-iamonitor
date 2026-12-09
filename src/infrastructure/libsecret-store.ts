import Gio from 'gi://Gio';
import Secret from 'gi://Secret';
import type { SecretKey, SecretStore } from '../ports/secret-store.js';

Gio._promisify(Secret, 'password_lookup', 'password_lookup_finish');
Gio._promisify(Secret, 'password_store', 'password_store_finish');
Gio._promisify(Secret, 'password_clear', 'password_clear_finish');

// GJS accepts an attribute map here; the generated typings declare an array instead.
const ATTRIBUTES = { key: Secret.SchemaAttributeType.STRING } as unknown as unknown[];
let schema: Secret.Schema | null = null;

/** Created on first use, not at import time. */
function getSchema(): Secret.Schema {
  schema ??= new Secret.Schema('org.gnome.shell.extensions.ai-quota-monitor', Secret.SchemaFlags.NONE, ATTRIBUTES);
  return schema;
}

const LABELS: Record<SecretKey, string> = {
  'zai-api-key': 'AI Quota Monitor: z.ai API key',
};

/** Stores user-provided secrets in the default GNOME keyring collection. */
export class LibsecretStore implements SecretStore {
  async lookup(key: SecretKey): Promise<string | null> {
    return (await Secret.password_lookup(getSchema(), { key }, null)) ?? null;
  }

  async store(key: SecretKey, value: string): Promise<void> {
    await Secret.password_store(getSchema(), { key }, Secret.COLLECTION_DEFAULT, LABELS[key], value, null);
  }

  async clear(key: SecretKey): Promise<void> {
    await Secret.password_clear(getSchema(), { key }, null);
  }
}
