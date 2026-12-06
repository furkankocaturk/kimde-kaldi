import test from 'node:test';
import assert from 'node:assert/strict';
import { addDuration, dateKey, dayDifference, reminderRules, validDate } from './dates.js';

test('Yerel takvim günü ve yıl geçişi', () => {
  assert.equal(dateKey(new Date(2026, 11, 1, 23, 59)), '2026-12-01');
  assert.equal(dayDifference('2026-12-31', '2027-01-02'), 2);
});
test('Ay sonu kısa aya ve artık yıla sığar', () => {
  assert.equal(addDuration('2028-01-31', 1, 'months'), '2028-02-29');
  assert.equal(addDuration('2027-01-31', 1, 'months'), '2027-02-28');
  assert.equal(addDuration('2026-12-31', 1, 'weeks'), '2027-01-07');
});
test('Geçersiz, kesirli veya sınır dışı süreler reddedilir', () => {
  assert.equal(validDate('2027-02-29'), false);
  assert.equal(addDuration('2100-12-31', 1, 'days'), '');
  assert.equal(addDuration('2026-02-01', 1.5, 'days'), '');
  assert.equal(addDuration('2026-02-01', 0, 'weeks'), '');
  assert.equal(addDuration('2026-02-01', 2, 'years'), '');
});
test('Yalnızca hatırlatması açık olan aktif kayıtlar Android’e iletilir', () => {
  const record = { id: 'a', title: 'Örnek', due: '2026-12-20', remind: true, closed: '' };
  assert.deepEqual(reminderRules([record, { ...record, id: 'b', remind: false }, { ...record, id: 'c', closed: '2026-12-17' }]),
    [{ id: 'a', title: 'Örnek', start: '2026-12-20' }]);
});
