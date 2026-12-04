import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, beijingDate, fridayOnOrBefore, isIsoDate, nearestFriday, resolveMonthDay, waybackTime } from '../src/dates.js';

test('beijingDate uses UTC+8', () => {
  assert.equal(beijingDate(new Date('2026-11-27T15:59:59Z')), '2026-11-27');
  assert.equal(beijingDate(new Date('2026-11-27T16:00:00Z')), '2026-11-28');
});

test('fridayOnOrBefore', () => {
  // 2026-11-27 is a Friday.
  assert.equal(fridayOnOrBefore('2026-11-27'), '2026-11-27');
  assert.equal(fridayOnOrBefore('2026-11-28'), '2026-11-27'); // Saturday
  assert.equal(fridayOnOrBefore('2026-11-30'), '2026-11-27'); // Monday
  assert.equal(fridayOnOrBefore('2026-12-02'), '2026-11-27'); // Wednesday
  assert.equal(fridayOnOrBefore('2026-12-03'), '2026-11-27'); // Thursday
  assert.equal(fridayOnOrBefore('2026-12-04'), '2026-12-04');
  assert.equal(fridayOnOrBefore('2027-01-01'), '2027-01-01');
});

test('nearestFriday', () => {
  assert.equal(nearestFriday('2026-11-27'), '2026-11-27');
  assert.equal(nearestFriday('2026-11-26'), '2026-11-27'); // Thursday
  assert.equal(nearestFriday('2026-11-28'), '2026-11-27'); // Saturday
  assert.equal(nearestFriday('2026-11-30'), '2026-11-27'); // Monday
  assert.equal(nearestFriday('2026-12-01'), '2026-12-04'); // Tuesday
  assert.equal(nearestFriday('2026-12-02'), '2026-12-04'); // Wednesday
});

test('addDays crosses months and years', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2024-03-01', -1), '2024-02-29');
});

test('isIsoDate', () => {
  assert.ok(isIsoDate('2024-02-29'));
  assert.ok(!isIsoDate('2026-02-29'));
  assert.ok(!isIsoDate('2026-1-2'));
});

test('resolveMonthDay picks the latest year that is not in the future', () => {
  assert.equal(resolveMonthDay(11, 27, '2026-12-03'), '2026-11-27');
  assert.equal(resolveMonthDay(12, 26, '2027-01-02'), '2026-12-26');
  assert.equal(resolveMonthDay(1, 1, '2026-12-31'), '2027-01-01'); // one day of slack
  assert.equal(resolveMonthDay(12, 5, '2026-12-03'), '2025-12-05');
  assert.equal(resolveMonthDay(2, 29, '2025-03-01'), '2024-02-29');
});

test('waybackTime', () => {
  assert.equal(waybackTime('20261128061753').toISOString(), '2026-11-28T06:17:53.000Z');
  assert.throws(() => waybackTime('2026'));
});
