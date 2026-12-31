import { firstDayOfFreeBlock, isFreeDay, polishHolidays } from '../../../../src/modules/realization/logic/holidays';

describe('święta i bloki dni wolnych', () => {
  it('2027: 14 świąt, Wielkanoc 28.03, Boże Ciało 27.05', () => {
    expect(polishHolidays(2027)).toEqual([
      '2027-01-01', '2027-01-06', '2027-03-28', '2027-03-29', '2027-05-01', '2027-05-03', '2027-05-16',
      '2027-05-27', '2027-08-15', '2027-11-01', '2027-11-11', '2027-12-24', '2027-12-25', '2027-12-26',
    ]);
  });

  it('dzień wolny to sobota, niedziela albo święto', () => {
    expect(['2027-01-02', '2027-01-03', '2027-01-06'].map(isFreeDay)).toEqual([true, true, true]);
    expect(['2027-01-04', '2027-01-05'].map(isFreeDay)).toEqual([false, false]);
  });

  it.each([
    ['2027-01-03', '2027-01-01'],
    ['2027-01-10', '2027-01-09'],
    ['2027-01-06', '2027-01-06'],
    ['2027-01-05', '2027-01-05'],
  ])('blok zawierający %s zaczyna się %s', (day, first) => {
    expect(firstDayOfFreeBlock(day)).toBe(first);
  });
});
