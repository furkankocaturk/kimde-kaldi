import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './config.js';
import { makeBackup, mergeRecords, readBackup } from './records.js';

const record = {
  id: 'a', title: 'Örnek', detail: 'Deniz', note: '', remind: true,
  start: '2026-12-01', due: '2026-12-02', closed: '',
  ...(app.kind === 'loan' ? { category: 'out' } : { category: 'food', amount: 1, unit: 'days' })
};

test('Yedek aynı uygulamada okunur ve fazladan alanlar atılır', () => {
  const { name, text } = makeBackup([{ ...record, unwanted: 1 }]);
  assert.ok(name.startsWith(app.key + '-yedek-'));
  assert.deepEqual(readBackup(text), [record]);
});

test('Başka uygulama, yinelenen kimlik ve bozuk tarih reddedilir', () => {
  const payload = JSON.parse(makeBackup([record]).text);
  assert.throws(() => readBackup(JSON.stringify({ ...payload, app: 'diger' })));
  assert.throws(() => readBackup(makeBackup([record, record]).text));
  assert.throws(() => readBackup(makeBackup([{ ...record, due: '2027-02-29' }]).text));
});

test('Yeniden içe aktarma çoğaltmaz ve cihazdaki düzenlemeyi korur', () => {
  const edited = { ...record, title: 'Cihazdaki sürüm' };
  const source = [record, { ...record, id: 'b' }];
  const first = mergeRecords([edited], source);
  assert.deepEqual(first.records, [edited, source[1]]);
  assert.deepEqual([first.added, first.skipped], [1, 1]);
  const repeated = mergeRecords(first.records, source);
  assert.deepEqual([repeated.added, repeated.skipped], [0, 2]);
});
