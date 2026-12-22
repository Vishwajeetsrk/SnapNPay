import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatIsoToDmyNamed,
  formatIsoToDmyNumeric,
  getLocalTodayIso,
  parseFlexibleDateToIso,
} from '../src/utils/dateFormat.ts';

test('dateFormat formats YYYY-MM-DD as DD-MM-YYYY and DD-MMM-YYYY cleanly', () => {
  assert.equal(formatIsoToDmyNumeric('2026-12-22'), '22-12-2026');
  assert.equal(formatIsoToDmyNamed('2026-12-22'), '22-Dec-2026');
  assert.equal(formatIsoToDmyNumeric(''), '—');
});

test('parseFlexibleDateToIso accepts DD-MM-YYYY, DD/MM/YYYY, DD-MMM-YYYY, and YYYY-MM-DD and rejects invalid dates', () => {
  assert.equal(parseFlexibleDateToIso('22-12-2026'), '2026-12-22');
  assert.equal(parseFlexibleDateToIso('22/12/2026'), '2026-12-22');
  assert.equal(parseFlexibleDateToIso('22-Dec-2026'), '2026-12-22');
  assert.equal(parseFlexibleDateToIso('2026-12-22'), '2026-12-22');
  assert.equal(parseFlexibleDateToIso('31-02-2026'), null);
  assert.equal(parseFlexibleDateToIso('22-12'), null);
});

test('getLocalTodayIso formats local year, month, and day without UTC shift', () => {
  const sample = new Date(2026, 11, 22, 0, 15, 0);
  assert.equal(getLocalTodayIso(sample), '2026-12-22');
});
