import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {
  formatResetCountdown,
  panelSummary,
  PROVIDER_DISPLAY_NAMES,
  severityOf,
  type ProviderSnapshot,
  type Thresholds,
  type UsageWindow,
} from '../domain/usage.js';

const BAR_WIDTH_PX = 240;

export interface IndicatorActions {
  readonly onRefresh: () => void;
  readonly onOpenPreferences: () => void;
}

/** Panel button with a compact usage label and a popover that lists every quota window. */
export const QuotaIndicator = GObject.registerClass(
  class QuotaIndicator extends PanelMenu.Button {
    private readonly label: St.Label;
    private readonly providersSection: PopupMenu.PopupMenuSection;
    private readonly statusItem: PopupMenu.PopupMenuItem;

    constructor(actions: IndicatorActions) {
      super(0.0, 'AI Quota Monitor', false);

      const box = new St.BoxLayout({ style_class: 'panel-status-menu-box' });
      box.add_child(new St.Icon({ icon_name: 'utilities-system-monitor-symbolic', style_class: 'system-status-icon' }));
      this.label = new St.Label({ text: '…', y_align: Clutter.ActorAlign.CENTER, style_class: 'aiq-panel-label' });
      box.add_child(this.label);
      this.add_child(box);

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
      this.label.text = snapshots.length === 0 ? 'AI –' : panelSummary(snapshots);
      this.statusItem.label.text = `Updated ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;

      this.providersSection.removeAll();
      if (snapshots.length === 0) {
        this.providersSection.addMenuItem(new PopupMenu.PopupMenuItem('No providers enabled', { reactive: false }));
        return;
      }
      for (const snapshot of snapshots) this.addProvider(snapshot, thresholds, now);
    }

    private addProvider(snapshot: ProviderSnapshot, thresholds: Thresholds, now: Date): void {
      const name = PROVIDER_DISPLAY_NAMES[snapshot.provider];
      const title = snapshot.status === 'ok' && snapshot.plan ? `${name} · ${snapshot.plan}` : name;
      const header = new PopupMenu.PopupMenuItem(title, { reactive: false });
      header.label.add_style_class_name('aiq-provider-title');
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

  const row = new St.BoxLayout({ x_expand: true });
  row.add_child(new St.Label({ text: window.label, x_expand: true, style_class: 'aiq-window-label' }));
  const percent = `${Math.round(window.usedPercent)}%`;
  const reset = `resets in ${formatResetCountdown(window.resetsAt, now)}`;
  row.add_child(new St.Label({ text: `${percent} · ${reset}`, style_class: 'aiq-window-meta' }));
  column.add_child(row);

  const trough = new St.Widget({ style_class: 'aiq-bar-trough', width: BAR_WIDTH_PX });
  const fraction = Math.min(Math.max(window.usedPercent, 0), 100) / 100;
  const fill = new St.Widget({
    style_class: `aiq-bar-fill aiq-${severityOf(window.usedPercent, thresholds)}`,
    width: Math.round(BAR_WIDTH_PX * fraction),
  });
  trough.add_child(fill);
  column.add_child(trough);

  if (window.detail) column.add_child(new St.Label({ text: window.detail, style_class: 'aiq-window-detail' }));

  item.add_child(column);
  return item;
}

/** GObject.registerClass keeps the base constructor type; this restores the real signature. */
export function createQuotaIndicator(actions: IndicatorActions): QuotaIndicator {
  const Ctor = QuotaIndicator as unknown as new (actions: IndicatorActions) => QuotaIndicator;
  return new Ctor(actions);
}
