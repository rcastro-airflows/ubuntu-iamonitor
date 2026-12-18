/**
 * Domain model for subscription quota usage. Pure TypeScript: no GJS imports,
 * so it runs under GNOME Shell and under Node for tests.
 */

export type ProviderId = 'claude' | 'cursor' | 'zai' | 'antigravity' | 'codex';

export const PROVIDER_SHORT_NAMES: Record<ProviderId, string> = {
  claude: 'C',
  cursor: 'Cu',
  zai: 'Z',
  antigravity: 'AG',
  codex: 'CX',
};

export const PROVIDER_DISPLAY_NAMES: Record<ProviderId, string> = {
  claude: 'Claude',
  cursor: 'Cursor',
  zai: 'z.ai',
  antigravity: 'Antigravity',
  codex: 'Codex',
};

/** One quota window, for example the Claude 5-hour session or the weekly limit. */
export interface UsageWindow {
  readonly id: string;
  readonly label: string;
  /** Usage from 0 to 100. Values above 100 are allowed when a provider reports overage. */
  readonly usedPercent: number;
  readonly resetsAt: Date | null;
  /** Optional absolute figures, for example "312 / 500 requests". */
  readonly detail?: string;
  /**
   * Marks the window that represents the provider's real limit in the panel.
   * Without one, the panel shows the most used window.
   */
  readonly primary?: boolean;
}

export type ProviderSnapshot =
  | {
      readonly provider: ProviderId;
      readonly status: 'ok';
      readonly fetchedAt: Date;
      readonly windows: readonly UsageWindow[];
      readonly plan?: string;
    }
  | {
      readonly provider: ProviderId;
      readonly status: 'error';
      readonly fetchedAt: Date;
      readonly message: string;
    };

export type Severity = 'normal' | 'warning' | 'critical';

export interface Thresholds {
  readonly warning: number;
  readonly critical: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = { warning: 70, critical: 90 };

export function severityOf(usedPercent: number, thresholds: Thresholds = DEFAULT_THRESHOLDS): Severity {
  if (usedPercent >= thresholds.critical) return 'critical';
  if (usedPercent >= thresholds.warning) return 'warning';
  return 'normal';
}

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;

/** Human countdown until a window resets: "42m", "2h 14m", "3d 4h", "now" or "unknown". */
export function formatResetCountdown(resetsAt: Date | null, now: Date): string {
  if (resetsAt === null) return 'unknown';
  const totalMinutes = Math.floor((resetsAt.getTime() - now.getTime()) / MINUTE_MS);
  if (totalMinutes < 1) return 'now';
  if (totalMinutes < HOUR_MINUTES) return `${totalMinutes}m`;
  if (totalMinutes < DAY_MINUTES) {
    return `${Math.floor(totalMinutes / HOUR_MINUTES)}h ${totalMinutes % HOUR_MINUTES}m`;
  }
  const days = Math.floor(totalMinutes / DAY_MINUTES);
  const hours = Math.floor((totalMinutes % DAY_MINUTES) / HOUR_MINUTES);
  return `${days}d ${hours}h`;
}

/** The window closest to its limit, or null when there is nothing to show. */
export function peakWindow(snapshot: ProviderSnapshot): UsageWindow | null {
  if (snapshot.status !== 'ok' || snapshot.windows.length === 0) return null;
  return snapshot.windows.reduce((peak, w) => (w.usedPercent > peak.usedPercent ? w : peak));
}

export interface PanelEntry {
  readonly provider: ProviderId;
  /** "42%", "!" for an error, "–" when the provider has no windows. */
  readonly text: string;
  /** Peak usage used to colour the entry, or null when there is no usage figure. */
  readonly severityPercent: number | null;
}

/** One panel entry per provider: its primary (or most used) window, an error mark or a dash. */
export function panelEntries(snapshots: readonly ProviderSnapshot[]): PanelEntry[] {
  return snapshots.map((snapshot) => {
    if (snapshot.status === 'error') return { provider: snapshot.provider, text: '!', severityPercent: null };
    const peak = snapshot.windows.find((w) => w.primary) ?? peakWindow(snapshot);
    return peak === null
      ? { provider: snapshot.provider, text: '–', severityPercent: null }
      : { provider: snapshot.provider, text: `${Math.round(peak.usedPercent)}%`, severityPercent: peak.usedPercent };
  });
}

/** Compact text summary, for example "C 42% · Cu 80% · Z !". Used as the accessible name. */
export function panelSummary(snapshots: readonly ProviderSnapshot[]): string {
  return panelEntries(snapshots)
    .map((entry) => `${PROVIDER_SHORT_NAMES[entry.provider]} ${entry.text}`)
    .join(' · ');
}
