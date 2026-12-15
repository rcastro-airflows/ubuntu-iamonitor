import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {
  formatResetCountdown,
  panelEntries,
  panelSummary,
  PROVIDER_DISPLAY_NAMES,
  severityOf,
  type ProviderId,
  type ProviderSnapshot,
  type Thresholds,
  type UsageWindow,
} from '../domain/usage.js';

const BAR_MIN_WIDTH_PX = 240;

export interface IndicatorActions {
  readonly onRefresh: () => void;
  readonly onOpenPreferences: () => void;
}

export interface IndicatorOptions {
  /** Directory holding `<provider>-symbolic.svg` logos, shipped with the extension. */
  readonly iconsDir: string;
}

/** Symbolic logo for a provider; St recolours `-symbolic.svg` files to the panel foreground. */
function providerIcon(iconsDir: string, provider: ProviderId, styleClass: string): St.Icon {
  const file = Gio.File.new_for_path(GLib.build_filenamev([iconsDir, `${provider}-symbolic.svg`]));
  return new St.Icon({ gicon: new Gio.FileIcon({ file }), style_class: styleClass });
}

/** Panel button with a compact usage label and a popover that lists every quota window. */
export const QuotaIndicator = GObject.registerClass(
  class QuotaIndicator extends PanelMenu.Button {
    private readonly panelBox: St.BoxLayout;
    private readonly providersSection: PopupMenu.PopupMenuSection;
    private readonly statusItem: PopupMenu.PopupMenuItem;
    private readonly iconsDir: string;

    constructor(actions: IndicatorActions, options: IndicatorOptions) {
      super(0.0, 'AI Quota Monitor', false);
      this.iconsDir = options.iconsDir;

      this.panelBox = new St.BoxLayout({ style_class: 'panel-status-menu-box aiq-panel' });
      this.add_child(this.panelBox);
      this.showPlaceholder('…');

      const menu = this.menu as PopupMenu.PopupMenu;
      this.providersSection = new PopupMenu.PopupMenuSection();
      menu.addMenuItem(this.providersSection);
      menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

      this.statusItem = new PopupMenu.PopupMenuItem('Not refreshed yet', { reactive: false });
      menu.addMenuItem(this.statusItem);
      menu.addAction('Refresh now', () => actions.onRefresh());
      menu.addAction('Settings', () => actions.onOpenPreferences());
    }

    showLoading(): void {
      this.statusItem.label.text = 'Refreshing…';
    }

    update(snapshots: readonly ProviderSnapshot[], thresholds: Thresholds, now: Date): void {
      this.renderPanel(snapshots, thresholds);
      this.statusItem.label.text = `Updated ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

      this.providersSection.removeAll();
      if (snapshots.length === 0) {
        this.providersSection.addMenuItem(new PopupMenu.PopupMenuItem('No providers enabled', { reactive: false }));
        return;
      }
      for (const snapshot of snapshots) this.addProvider(snapshot, thresholds, now);
    }

    private showPlaceholder(text: string): void {
      this.panelBox.destroy_all_children();
      this.panelBox.add_child(new St.Icon({ icon_name: 'utilities-system-monitor-symbolic', style_class: 'system-status-icon' }));
      this.panelBox.add_child(new St.Label({ text, y_align: Clutter.ActorAlign.CENTER, style_class: 'aiq-panel-label' }));
    }

    /** Logo plus peak usage per provider, coloured by severity. */
    private renderPanel(snapshots: readonly ProviderSnapshot[], thresholds: Thresholds): void {
      if (snapshots.length === 0) {
        this.showPlaceholder('–');
        this.accessible_name = 'AI Quota Monitor: no providers enabled';
        return;
      }
      this.panelBox.destroy_all_children();
      for (const entry of panelEntries(snapshots)) {
        this.panelBox.add_child(providerIcon(this.iconsDir, entry.provider, 'system-status-icon aiq-panel-logo'));
        const severity = entry.severityPercent === null ? 'none' : severityOf(entry.severityPercent, thresholds);
        this.panelBox.add_child(
          new St.Label({ text: entry.text, y_align: Clutter.ActorAlign.CENTER, style_class: `aiq-panel-label aiq-text-${severity}` }),
        );
      }
      this.accessible_name = `AI Quota Monitor: ${panelSummary(snapshots)}`;
    }

    private addProvider(snapshot: ProviderSnapshot, thresholds: Thresholds, now: Date): void {
      const name = PROVIDER_DISPLAY_NAMES[snapshot.provider];
      const title = snapshot.status === 'ok' && snapshot.plan ? `${name} · ${snapshot.plan}` : name;
      const header = new PopupMenu.PopupBaseMenuItem({ reactive: false });
      header.add_child(providerIcon(this.iconsDir, snapshot.provider, 'popup-menu-icon aiq-provider-logo'));
      header.add_child(new St.Label({ text: title, y_align: Clutter.ActorAlign.CENTER, style_class: 'aiq-provider-title' }));
      this.providersSection.addMenuItem(header);

      if (snapshot.status === 'error') {
        const error = new PopupMenu.PopupMenuItem(snapshot.message, { reactive: false });
        error.label.add_style_class_name('aiq-error');
        this.providersSection.addMenuItem(error);
        return;
      }
      if (snapshot.windows.length === 0) {
        this.providersSection.addMenuItem(new PopupMenu.PopupMenuItem('No quota data', { reactive: false }));
        return;
      }
      for (const window of snapshot.windows) {
        this.providersSection.addMenuItem(createWindowItem(window, thresholds, now));
      }
    }
  },
);

export type QuotaIndicator = InstanceType<typeof QuotaIndicator>;

function createWindowItem(window: UsageWindow, thresholds: Thresholds, now: Date): PopupMenu.PopupBaseMenuItem {
  const item = new PopupMenu.PopupBaseMenuItem({ reactive: false });
  const column = new St.BoxLayout({ vertical: true, x_expand: true, style_class: 'aiq-window' });

  const row = new St.BoxLayout({ x_expand: true, style_class: 'aiq-window-row' });
  const label = new St.Label({ text: window.label, x_expand: true, style_class: 'aiq-window-label' });
  // Long labels shrink with an ellipsis instead of drawing under the usage text.
  label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
  row.add_child(label);
  const percent = `${Math.round(window.usedPercent)}%`;
  const reset = `resets in ${formatResetCountdown(window.resetsAt, now)}`;
  row.add_child(new St.Label({ text: `${percent} · ${reset}`, style_class: 'aiq-window-meta' }));
  column.add_child(row);

  // The trough stretches with the popover; the fill follows its real width.
  const trough = new St.Widget({ style_class: 'aiq-bar-trough', x_expand: true, min_width: BAR_MIN_WIDTH_PX });
  const fraction = Math.min(Math.max(window.usedPercent, 0), 100) / 100;
  const fill = new St.Widget({ style_class: `aiq-bar-fill aiq-${severityOf(window.usedPercent, thresholds)}` });
  trough.add_child(fill);
  trough.connect('notify::width', () => {
    fill.width = Math.round(trough.width * fraction);
  });
  column.add_child(trough);

  if (window.detail) column.add_child(new St.Label({ text: window.detail, style_class: 'aiq-window-detail' }));

  item.add_child(column);
  return item;
}

/** GObject.registerClass keeps the base constructor type; this restores the real signature. */
export function createQuotaIndicator(actions: IndicatorActions, options: IndicatorOptions): QuotaIndicator {
  const Ctor = QuotaIndicator as unknown as new (actions: IndicatorActions, options: IndicatorOptions) => QuotaIndicator;
  return new Ctor(actions, options);
}
