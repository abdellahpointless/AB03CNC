import { describe, expect, it } from 'vitest';
import { fmtDate, fmtTime } from '../src/i18n/format';
import { currentRegion } from '../src/lib/instance';

// Hunt E1-15: a country's page shows instants in the country's zone (Morocco here, as in tests), whatever the PC's
// (run with TZ=Europe/Istanbul to see it), and a calendar day stays that day.
describe('dates and times on a country page', () => {
  it("shows a time in the country's zone", () => {
    const at = Date.UTC(2026, 10, 27, 23, 0);
    const there = new Intl.DateTimeFormat('en-GB', { timeZone: currentRegion().timeZone, hour: '2-digit', minute: '2-digit' }).format(at);
    expect(fmtTime(at)).toBe(there);
  });

  it('keeps a calendar day the same day', () => {
    expect(fmtDate('2026-11-27')).toBe('27/11/2026');
    expect(fmtDate('2026-11-27T00:00')).toBe('27/11/2026');
  });
});
