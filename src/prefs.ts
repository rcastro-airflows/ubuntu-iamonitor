import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
import { PROVIDER_DISPLAY_NAMES, type ProviderId } from './domain/usage.js';
import { LibsecretStore } from './infrastructure/libsecret-store.js';

const PROVIDER_IDS: readonly ProviderId[] = ['claude', 'cursor', 'zai', 'antigravity', 'codex'];

const PROVIDER_HINTS: Record<ProviderId, string> = {
  claude: 'Uses the Claude Code login (~/.claude/.credentials.json)',
  cursor: 'Uses the Cursor app login, or cursor-agent login',
  zai: 'Needs an API key (stored in the GNOME keyring)',
  antigravity: 'Runs `agy usage`, or reads the Antigravity editor while it runs',
  codex: 'Uses the Codex / ChatGPT app login (~/.codex/auth.json)',
};

export default class AiQuotaMonitorPreferences extends ExtensionPreferences {
  override async fillPreferencesWindow(window: Adw.PreferencesWindow): Promise<void> {
    const settings = this.getSettings();
    const page = new Adw.PreferencesPage({ title: 'General', icon_name: 'preferences-system-symbolic' });
    window.add(page);

    page.add(this.providersGroup(settings));
    page.add(this.zaiGroup());
    page.add(this.refreshGroup(settings));
  }

  private providersGroup(settings: Gio.Settings): Adw.PreferencesGroup {
    const group = new Adw.PreferencesGroup({ title: 'Providers', description: 'Shown in the panel in this order' });
    for (const id of PROVIDER_IDS) {
      const row = new Adw.SwitchRow({ title: PROVIDER_DISPLAY_NAMES[id], subtitle: PROVIDER_HINTS[id] });
      row.active = settings.get_strv('enabled-providers').includes(id);
      row.connect('notify::active', () => {
        const current = settings.get_strv('enabled-providers').filter((p) => p !== id);
        const next = row.active ? PROVIDER_IDS.filter((p) => p === id || current.includes(p)) : current;
        settings.set_strv('enabled-providers', next);
      });
      group.add(row);
    }
    return group;
  }

  private zaiGroup(): Adw.PreferencesGroup {
    const secrets = new LibsecretStore();
    const group = new Adw.PreferencesGroup({
      title: 'z.ai',
      description: 'API key from the z.ai console. Stored in the GNOME keyring, never in GSettings.',
    });
    const entry = new Adw.PasswordEntryRow({ title: 'API key', show_apply_button: true });
    const status = new Adw.ActionRow({ title: 'Status', subtitle: 'Checking keyring…' });
    const clear = new Gtk.Button({ label: 'Remove', valign: Gtk.Align.CENTER, css_classes: ['destructive-action'] });
    status.add_suffix(clear);

    const refreshStatus = async () => {
      const stored = await secrets.lookup('zai-api-key');
      status.subtitle = stored ? 'A key is stored' : 'No key stored';
      clear.sensitive = stored !== null;
    };
    entry.connect('apply', () => {
      const value = entry.text.trim();
      if (!value) return;
      secrets
        .store('zai-api-key', value)
        .then(() => {
          entry.text = '';
          return refreshStatus();
        })
        .catch(() => {
          status.subtitle = 'Could not save the key to the keyring';
        });
    });
    clear.connect('clicked', () => {
      secrets
        .clear('zai-api-key')
        .then(refreshStatus)
        .catch(() => {
          status.subtitle = 'Could not remove the key from the keyring';
        });
    });
    refreshStatus().catch(() => {
      status.subtitle = 'Keyring unavailable';
    });

    group.add(entry);
    group.add(status);
    return group;
  }

  private refreshGroup(settings: Gio.Settings): Adw.PreferencesGroup {
    const group = new Adw.PreferencesGroup({ title: 'Refresh and thresholds' });
    const spin = (key: string, title: string, subtitle: string, lower: number, upper: number, step: number) => {
      const row = new Adw.SpinRow({
        title,
        subtitle,
        adjustment: new Gtk.Adjustment({ lower, upper, step_increment: step, page_increment: step * 5 }),
      });
      settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
      group.add(row);
    };
    spin('refresh-interval', 'Refresh interval', 'Seconds between updates', 60, 3600, 30);
    spin('request-timeout', 'Request timeout', 'Seconds before a provider is marked as failed', 5, 60, 1);
    spin('warning-threshold', 'Warning threshold', 'Usage percentage shown in yellow', 1, 100, 5);
    spin('critical-threshold', 'Critical threshold', 'Usage percentage shown in red', 1, 100, 5);
    return group;
  }
}
