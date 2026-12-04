import { addDays, weekOf, weekStart } from './dates';

describe('calendar helpers', () => {
  it('starts weeks on Monday', () => {
    expect(weekStart('2026-12-04')).toBe('2026-11-30'); // Friday → Monday
    expect(weekStart('2026-11-30')).toBe('2026-11-30'); // Monday stays
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // Sunday belongs to the week before
  });

  it('lists the 7 days of a week across a month boundary', () => {
    expect(weekOf('2026-12-04')).toEqual([
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
  });

  it('crosses years and leap days', () => {
    expect(weekOf('2027-01-01')[0]).toBe('2026-12-28');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
});
