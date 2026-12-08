import { untilMidnight } from './use-today';

describe('untilMidnight', () => {
  it('waits until just past the next local midnight', () => {
    expect(untilMidnight(new Date(2026, 11, 8, 23, 59, 0))).toBe(61_000);
    expect(untilMidnight(new Date(2026, 11, 31, 0, 0, 0))).toBe(24 * 3600_000 + 1000);
  });
});
