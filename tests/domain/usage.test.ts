import { describe, expect, it } from 'vitest';
import {
  formatResetCountdown,
  panelEntries,
  panelSummary,
  peakWindow,
  severityOf,
  type ProviderSnapshot,
} from '../../src/domain/usage.js';

const now = new Date('2026-12-09T10:00:00Z');

describe('severityOf', () => {
  it('maps usage to normal, warning and critical with default thresholds', () => {
    expect(severityOf(69.9)).toBe('normal');
    expect(severityOf(70)).toBe('warning');
    expect(severityOf(90)).toBe('critical');
  });

  it('honours custom thresholds', () => {
    expect(severityOf(50, { warning: 40, critical: 60 })).toBe('warning');
  });
});

describe('formatResetCountdown', () => {
  it('formats minutes, hours and days', () => {
    expect(formatResetCountdown(new Date('2026-12-09T10:42:00Z'), now)).toBe('42m');
    expect(formatResetCountdown(new Date('2026-12-09T12:14:30Z'), now)).toBe('2h 14m');
    expect(formatResetCountdown(new Date('2026-12-12T14:00:00Z'), now)).toBe('3d 4h');
  });

  it('returns "now" for past or imminent resets and "unknown" without a date', () => {
    expect(formatResetCountdown(new Date('2026-12-09T09:00:00Z'), now)).toBe('now');
    expect(formatResetCountdown(new Date('2026-12-09T10:00:20Z'), now)).toBe('now');
    expect(formatResetCountdown(null, now)).toBe('unknown');
  });
});

const ok = (provider: ProviderSnapshot['provider'], percents: number[]): ProviderSnapshot => ({
  provider,
  status: 'ok',
  fetchedAt: now,
  windows: percents.map((usedPercent, i) => ({ id: `w${i}`, label: `W${i}`, usedPercent, resetsAt: null })),
});

describe('peakWindow', () => {
  it('returns the most used window', () => {
    expect(peakWindow(ok('claude', [10, 85, 40]))?.id).toBe('w1');
  });

  it('returns null for errors and empty snapshots', () => {
    expect(peakWindow(ok('claude', []))).toBeNull();
    expect(peakWindow({ provider: 'cursor', status: 'error', message: 'x', fetchedAt: now })).toBeNull();
  });
});

describe('panelSummary', () => {
  it('joins the peak usage of each provider with its short name', () => {
    const text = panelSummary([
      ok('claude', [42.4, 12]),
      ok('cursor', [80]),
      { provider: 'zai', status: 'error', message: 'timeout', fetchedAt: now },
    ]);
    expect(text).toBe('C 42% · Cu 80% · Z !');
  });

  it('shows a dash for a provider without windows and an empty string without providers', () => {
    expect(panelSummary([ok('antigravity', [])])).toBe('AG –');
    expect(panelSummary([])).toBe('');
  });
});

describe('panelEntries', () => {
  it('pairs each provider with its peak usage, error mark or dash', () => {
    expect(
      panelEntries([
        ok('claude', [42.4, 12]),
        { provider: 'zai', status: 'error', message: 'timeout', fetchedAt: now },
        ok('antigravity', []),
      ]),
    ).toEqual([
      { provider: 'claude', text: '42%', severityPercent: 42.4 },
      { provider: 'zai', text: '!', severityPercent: null },
      { provider: 'antigravity', text: '–', severityPercent: null },
    ]);
  });
});

describe('panelEntries with a primary window', () => {
  it('shows the primary window instead of the most used one', () => {
    const cursor: ProviderSnapshot = {
      provider: 'cursor',
      status: 'ok',
      fetchedAt: now,
      windows: [
        { id: 'total', label: 'Included usage', usedPercent: 39, resetsAt: null, primary: true },
        { id: 'api', label: 'Named models', usedPercent: 100, resetsAt: null },
      ],
    };
    expect(panelEntries([cursor])).toEqual([{ provider: 'cursor', text: '39%', severityPercent: 39 }]);
  });
});
