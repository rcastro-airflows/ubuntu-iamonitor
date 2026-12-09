import type Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { refreshAll } from './application/refresh.js';
import type { ProviderSnapshot, Thresholds } from './domain/usage.js';
import { GioCommandRunner } from './infrastructure/gio-command-runner.js';
import { GnomeCursorDesktopStore } from './infrastructure/cursor-desktop-store.js';
import { glibHmacSha1 } from './infrastructure/glib-hmac.js';
import { GioFileReader } from './infrastructure/gio-file-reader.js';
import { LibsecretStore } from './infrastructure/libsecret-store.js';
import { SoupHttpClient } from './infrastructure/soup-http-client.js';
import type { UsageProvider } from './ports/usage-provider.js';
import { createProviders } from './providers/registry.js';
import { createQuotaIndicator, type QuotaIndicator } from './ui/indicator.js';

export default class AiQuotaMonitorExtension extends Extension {
  private settings: Gio.Settings | null = null;
  private indicator: QuotaIndicator | null = null;
  private http: SoupHttpClient | null = null;
  private providers: UsageProvider[] = [];
  private lastSnapshots: ProviderSnapshot[] | null = null;
  private timerId: number | null = null;
  private settingsHandlerIds: number[] = [];
  /** Incremented on every refresh and on disable, so late results from an old refresh are dropped. */
  private generation = 0;

  enable(): void {
    this.settings = this.getSettings();
    this.indicator = createQuotaIndicator({
      onRefresh: () => void this.refresh(),
      onOpenPreferences: () => this.openPreferences(),
    }, { iconsDir: GLib.build_filenamev([this.path, 'icons']) });
    Main.panel.addToStatusArea(this.uuid, this.indicator);

    const settings = this.settings;
    this.settingsHandlerIds = [
      ...['enabled-providers', 'request-timeout', 'refresh-interval'].map((key) =>
        settings.connect(`changed::${key}`, () => this.rebuild()),
      ),
      // Threshold changes only recolour the last results; no network refresh.
      ...['warning-threshold', 'critical-threshold'].map((key) => settings.connect(`changed::${key}`, () => this.render())),
    ];
    this.rebuild();
  }

  disable(): void {
    this.generation++;
    this.stopTimer();
    for (const id of this.settingsHandlerIds) this.settings?.disconnect(id);
    this.settingsHandlerIds = [];
    this.http?.dispose();
    this.http = null;
    this.providers = [];
    this.lastSnapshots = null;
    this.indicator?.destroy();
    this.indicator = null;
    this.settings = null;
  }

  private rebuild(): void {
    const settings = this.settings;
    if (settings === null) return;

    this.http?.dispose();
    this.http = new SoupHttpClient(settings.get_uint('request-timeout'));
    this.providers = createProviders(settings.get_strv('enabled-providers'), {
      http: this.http,
      files: new GioFileReader(),
      clock: () => new Date(),
      secrets: new LibsecretStore(),
      cursorDesktop: new GnomeCursorDesktopStore(),
      hmacSha1: glibHmacSha1,
      commands: new GioCommandRunner(),
    });

    this.stopTimer();
    this.timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, settings.get_uint('refresh-interval'), () => {
      void this.refresh();
      return GLib.SOURCE_CONTINUE;
    });
    void this.refresh();
  }

  private async refresh(): Promise<void> {
    const settings = this.settings;
    if (settings === null || this.indicator === null) return;

    const generation = ++this.generation;
    this.indicator.showLoading();
    const snapshots = await refreshAll(this.providers, { timeoutMs: settings.get_uint('request-timeout') * 1000 });
    if (generation !== this.generation || this.indicator === null) return;

    this.lastSnapshots = snapshots;
    this.render();
  }

  private render(): void {
    const settings = this.settings;
    if (settings === null || this.indicator === null || this.lastSnapshots === null) return;
    const thresholds: Thresholds = {
      warning: settings.get_uint('warning-threshold'),
      critical: settings.get_uint('critical-threshold'),
    };
    this.indicator.update(this.lastSnapshots, thresholds, new Date());
  }

  private stopTimer(): void {
    if (this.timerId !== null) {
      GLib.Source.remove(this.timerId);
      this.timerId = null;
    }
  }
}
