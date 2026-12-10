import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rentalDays, bookedDates, today } from '@fieldwork/shared/rental';
import { reportSeries } from '../../client/src/utils/reportSeries.js';

test('inclusive date pricing handles leap days and calendar boundaries', () => {
  assert.equal(rentalDays('2028-02-28', '2028-03-01'), 3);
  assert.equal(rentalDays('2027-01-01', '2027-01-01'), 1);
  assert.deepEqual(bookedDates('2028-02-28', 3), [
    '2028-02-28',
    '2028-02-29',
    '2028-03-01',
  ]);
});
test('invalid, reversed, and excessive date ranges are rejected', () => {
  for (const [start, end] of [
    ['2027-02-29', '2027-03-01'],
    ['2027-01-03', '2027-01-01'],
    ['2027-01-01', '2027-05-01'],
    ['bad', '2027-01-01'],
  ])
    assert.throws(() => rentalDays(start, end));
});
test('today uses IST calendar date across UTC midnight boundary', () => {
  // 20:00 UTC on Dec 3 is 01:30 IST on Dec 4
  assert.equal(today(new Date('2026-12-03T20:00:00Z')), '2026-12-04');
  // 18:29 UTC on Dec 3 is 23:59 IST on Dec 3
  assert.equal(today(new Date('2026-12-03T18:29:00Z')), '2026-12-03');
});

test('90-day charts use twelve full weeks and a final six-day bucket', () => {
  const rows = reportSeries(
    '2026-01-01',
    '2026-03-31',
    [
      { _id: '2026-01-07', count: 2 },
      { _id: '2026-01-08', count: 3 },
    ],
    [{ _id: '2026-03-31', collected: 1050, refunded: 200 }]
  );
  assert.equal(rows.length, 13);
  assert.equal(rows[0].requests, 2);
  assert.equal(rows[1].requests, 3);
  assert.deepEqual(rows.at(-1), {
    start: '2026-03-26',
    end: '2026-03-31',
    requests: 0,
    collected: 10.5,
    refundBar: -2,
  });
});
