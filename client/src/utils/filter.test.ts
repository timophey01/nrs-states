import { describe, expect, it } from 'vitest';
import { matchesFilter } from './filter';

const names = ['Alabama', 'Connecticut', 'Maine', 'Minnesota', 'Nebraska', 'Nevada', 'New York', 'North Carolina', 'South Dakota', 'Tennessee', 'Texas'];

describe('matchesFilter', () => {
  it('matches partial text anywhere, case-insensitively', () => {
    const expected = ['Connecticut', 'Maine', 'Minnesota', 'Nebraska', 'Nevada', 'New York', 'Tennessee'];
    expect(names.filter((n) => matchesFilter(n, 'ne'))).toEqual(expected);
    expect(names.filter((n) => matchesFilter(n, 'NE'))).toEqual(expected);
    expect(names.filter((n) => matchesFilter(n, 'nE'))).toEqual(expected);
  });

  it('returns everything for an empty query', () => {
    expect(names.every((n) => matchesFilter(n, ''))).toBe(true);
  });

  it('treats spaces as part of the query', () => {
    expect(names.filter((n) => matchesFilter(n, 'h '))).toEqual(['North Carolina', 'South Dakota']);
    expect(names.filter((n) => matchesFilter(n, ' '))).toEqual(['New York', 'North Carolina', 'South Dakota']);
  });
});
