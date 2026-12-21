import { describe, expect, it } from 'vitest';
import { filterByName } from './filter';

const names = ['Alabama', 'Connecticut', 'Maine', 'Minnesota', 'Nebraska', 'Nevada', 'New York', 'North Carolina', 'South Dakota', 'Tennessee', 'Texas'];
const filter = (query: string) => filterByName(names, query, (n) => n);

describe('filterByName', () => {
  it('matches partial text anywhere, case-insensitively, prefix matches first', () => {
    const expected = ['Nebraska', 'Nevada', 'New York', 'Connecticut', 'Maine', 'Minnesota', 'Tennessee'];
    expect(filter('ne')).toEqual(expected);
    expect(filter('NE')).toEqual(expected);
    expect(filter('nE')).toEqual(expected);
  });

  it('keeps the original order within each group', () => {
    expect(filter('a')).toEqual(['Alabama', 'Maine', 'Minnesota', 'Nebraska', 'Nevada', 'North Carolina', 'South Dakota', 'Texas']);
  });

  it('returns everything in the original order for an empty query', () => {
    expect(filter('')).toEqual(names);
  });

  it('treats spaces as part of the query', () => {
    expect(filter('h ')).toEqual(['North Carolina', 'South Dakota']);
    expect(filter(' ')).toEqual(['New York', 'North Carolina', 'South Dakota']);
  });
});
