import { addDays, maskDate, parseBirthDate, weekOf, weekStart } from './dates';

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

describe('parseBirthDate', () => {
  const now = new Date(2026, 11, 5);
  it('reads дд.мм.рррр and similar separators', () => {
    expect(parseBirthDate('15.06.1996', now)).toBe('1996-06-15');
    expect(parseBirthDate(' 1/2/1990 ', now)).toBe('1990-02-01');
  });
  it('rejects impossible, future and partial dates', () => {
    expect(parseBirthDate('31.02.1990', now)).toBeNull();
    expect(parseBirthDate('01.01.2027', now)).toBeNull();
    expect(parseBirthDate('15.06.96', now)).toBeNull();
    expect(parseBirthDate('', now)).toBeNull();
  });
});

describe('maskDate', () => {
  it('puts the dots in while digits are typed', () => {
    expect(['1', '15', '150', '1506', '15061', '15061996', '150619961'].map(maskDate)).toEqual([
      '1', '15', '15.0', '15.06', '15.06.1', '15.06.1996', '15.06.1996',
    ]);
    expect(maskDate('15.06.1996')).toBe('15.06.1996');
    expect(maskDate('15.0')).toBe('15.0'); // backspace over a dot just removes the digit before
  });
});
