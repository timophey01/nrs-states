import { describe, expect, it } from 'vitest';
import { buildState, parseCounties, parseIndex, ValidationError } from '../../src/import/validate.js';

const entry = (over: Record<string, unknown> = {}) => ({
  state: 'Iowa',
  population: 30,
  counties: 2,
  detail: 'http://localhost:nnn/state/Iowa',
  ...over,
});

describe('parseIndex', () => {
  it('accepts well-formed entries and drops the detail link', () => {
    expect(parseIndex([entry(), entry({ state: 'New York' })])).toEqual([
      { state: 'Iowa', population: 30, counties: 2 },
      { state: 'New York', population: 30, counties: 2 },
    ]);
  });

  it.each([
    ['path traversal', { state: '../etc/passwd' }],
    ['slash', { state: 'New/York' }],
    ['backslash', { state: 'New\\York' }],
    ['empty name', { state: '' }],
    ['leading space', { state: ' Iowa' }],
    ['non-string name', { state: 42 }],
    ['negative population', { population: -1 }],
    ['fractional population', { population: 1.5 }],
    ['population above int32', { population: 2 ** 31 }],
    ['string population', { population: '30' }],
    ['missing detail', { detail: undefined }],
  ])('rejects %s', (_label, over) => {
    const item = entry(over);
    if (item.detail === undefined) delete (item as Partial<typeof item>).detail;
    expect(() => parseIndex([item])).toThrow(ValidationError);
  });

  it('rejects unexpected keys', () => {
    expect(() => parseIndex([{ ...entry(), extra: true }])).toThrow(/expected keys/);
  });

  it('rejects duplicate states', () => {
    expect(() => parseIndex([entry(), entry()])).toThrow(/duplicate state/);
  });

  it('rejects a non-array or empty index', () => {
    expect(() => parseIndex({})).toThrow(ValidationError);
    expect(() => parseIndex([])).toThrow(ValidationError);
  });
});

describe('parseCounties', () => {
  it('keeps the original order and non-ASCII names', () => {
    const raw = [
      { county: 'Doña Ana County', population: 1 },
      { county: 'Bernalillo County', population: 2 },
    ];
    expect(parseCounties('New Mexico', raw)).toEqual(raw);
  });

  it.each([
    ['blank name', { county: '   ', population: 1 }],
    ['negative population', { county: 'A', population: -5 }],
    ['extra key', { county: 'A', population: 1, fips: '001' }],
    ['missing population', { county: 'A' }],
    ['too long name', { county: 'x'.repeat(201), population: 1 }],
  ])('rejects %s', (_label, county) => {
    expect(() => parseCounties('Iowa', [county])).toThrow(ValidationError);
  });

  it('rejects duplicate counties within a state', () => {
    expect(() =>
      parseCounties('Iowa', [
        { county: 'Adair County', population: 1 },
        { county: 'Adair County', population: 2 },
      ]),
    ).toThrow(/duplicate county/);
  });
});

describe('buildState', () => {
  const counties = [
    { county: 'A', population: 10 },
    { county: 'B', population: 20 },
  ];

  it('returns no warning when the totals match', () => {
    expect(buildState({ state: 'Iowa', population: 30, counties: 2 }, counties).warning).toBeUndefined();
  });

  it('warns but does not fail when county totals differ from the state record', () => {
    const { state, warning } = buildState({ state: 'Iowa', population: 29, counties: 2 }, counties);
    expect(state.counties).toHaveLength(2);
    expect(warning).toMatch(/differs .* by 1/);
  });

  it('fails when the county count disagrees with the index', () => {
    expect(() => buildState({ state: 'Iowa', population: 30, counties: 3 }, counties)).toThrow(/3 counties/);
  });
});
