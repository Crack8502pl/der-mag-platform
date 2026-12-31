import { MAX_DB_INTEGER } from '../../../../src/modules/realization/contracts';
import { RealizationError } from '../../../../src/modules/realization/errors';
import { parseIdList, parseIsoDate, parseReason } from '../../../../src/modules/realization/logic/validation';
import { isBrigadeRestricted } from '../../../../src/modules/realization/logic/visibility';

const MESSAGE = 'Niepoprawna wartość.';

const expectValidationError = (operation: () => unknown) => {
  expect(operation).toThrow(RealizationError);
  expect(operation).toThrow(expect.objectContaining({ code: 'VALIDATION_FAILED', message: MESSAGE }));
};

describe('parseIdList', () => {
  it('zwraca liczby, także z ciągów cyfr i z wartością graniczną', () => {
    expect(parseIdList([1, '2', MAX_DB_INTEGER], MESSAGE)).toEqual([1, 2, MAX_DB_INTEGER]);
  });

  it('przyjmuje 200 pozycji', () => {
    expect(parseIdList(Array.from({ length: 200 }, (_, i) => i + 1), MESSAGE)).toHaveLength(200);
  });

  it.each([
    ['brak listy', undefined],
    ['pusta lista', []],
    ['201 pozycji', Array.from({ length: 201 }, (_, i) => i + 1)],
    ['zero', [0]],
    ['liczba ujemna', [-1]],
    ['ułamek', [1.5]],
    ['tekst', ['a']],
    ['powyżej int4', [9999999999]],
    ['powtórzenie', [1, '1']],
    ['dziura w tablicy', new Array(1)]
  ])('odrzuca: %s', (_label, value) => {
    expectValidationError(() => parseIdList(value, MESSAGE));
  });
});

describe('parseReason', () => {
  it('przycina powód', () => {
    expect(parseReason('  1234567890  ', MESSAGE)).toBe('1234567890');
  });

  it.each([undefined, 1234567890, '  123456789  '])('odrzuca %p', (value) => {
    expectValidationError(() => parseReason(value, MESSAGE));
  });
});

describe('parseIsoDate', () => {
  it.each([
    ['2026-12-31T10:00:00Z', '2026-12-31T10:00:00.000Z'],
    ['2026-12-31T10:00+01:00', '2026-12-31T09:00:00.000Z'],
    ['2028-02-29T23:30:00.500-02:00', '2028-03-01T01:30:00.500Z']
  ])('przyjmuje %s', (value, expected) => {
    expect(parseIsoDate(value, MESSAGE).toISOString()).toBe(expected);
  });

  it.each([
    undefined,
    '',
    '2026-12-31',
    '2026-12-31T10:00:00',
    '2026-02-30T10:00:00Z',
    '2026-13-01T10:00:00Z',
    '2026-12-31T24:00:00Z',
    '2026-12-31T10:00:00+0100'
  ])('odrzuca %p', (value) => {
    expectValidationError(() => parseIsoDate(value, MESSAGE));
  });
});

describe('isBrigadeRestricted', () => {
  it('nie ogranicza admina', () => {
    expect(isBrigadeRestricted({ all: true, realization: { execute: true } })).toBe(false);
  });

  it('nie ogranicza osoby z plan', () => {
    expect(isBrigadeRestricted({ realization: { execute: true, plan: true } })).toBe(false);
  });

  it('ogranicza osobę z execute bez plan', () => {
    expect(isBrigadeRestricted({ realization: { read: true, execute: true } })).toBe(true);
  });

  it('nie ogranicza osoby tylko z read ani bez uprawnień realizacji', () => {
    expect(isBrigadeRestricted({ realization: { read: true } })).toBe(false);
    expect(isBrigadeRestricted({})).toBe(false);
  });
});
