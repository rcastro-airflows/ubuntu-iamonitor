import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Secret from 'gi://Secret';
import type { CursorDesktopStore } from '../ports/cursor-desktop-store.js';

Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async', 'communicate_utf8_finish');
Gio._promisify(Secret, 'password_lookup', 'password_lookup_finish');

// Reads one key from the SQLite state database in read-only mode. The value printed is the encrypted blob.
const READ_TOKEN_SCRIPT = [
  'import sqlite3, sys',
  "c = sqlite3.connect('file:' + sys.argv[1] + '?mode=ro', uri=True)",
  "r = c.execute(\"SELECT value FROM ItemTable WHERE key = 'cursorAuth/accessToken'\").fetchone()",
  "sys.stdout.write(r[0] if r else '')",
].join('\n');

// Chromium/Electron "Safe Storage" item. Attribute map: GJS override; typings declare an array.
const CHROMIUM_ATTRIBUTES = { application: Secret.SchemaAttributeType.STRING } as unknown as unknown[];
let chromiumSchema: Secret.Schema | null = null;

/** Created on first use, not at import time. */
function getChromiumSchema(): Secret.Schema {
  chromiumSchema ??= new Secret.Schema(
    'chrome_libsecret_os_crypt_password_v2',
    Secret.SchemaFlags.DONT_MATCH_NAME,
    CHROMIUM_ATTRIBUTES,
  );
  return chromiumSchema;
}

function stateDatabasePath(): string {
  const configHome = GLib.getenv('XDG_CONFIG_HOME') ?? GLib.build_filenamev([GLib.get_home_dir(), '.config']);
  return GLib.build_filenamev([configHome, 'Cursor', 'User', 'globalStorage', 'state.vscdb']);
}

export class GnomeCursorDesktopStore implements CursorDesktopStore {
  async readAccessToken(): Promise<string | null> {
    const path = stateDatabasePath();
    if (!GLib.file_test(path, GLib.FileTest.EXISTS)) return null;

    const process = Gio.Subprocess.new(
      ['/usr/bin/python3', '-I', '-c', READ_TOKEN_SCRIPT, path],
      Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE,
    );
    const [stdout] = await process.communicate_utf8_async(null, null);
    if (!process.get_successful()) throw new Error('Cannot read Cursor state database');
    return stdout ? stdout : null;
  }

  async readKeyringPassword(): Promise<string | null> {
    return (await Secret.password_lookup(getChromiumSchema(), { application: 'Cursor' }, null)) ?? null;
  }
}
