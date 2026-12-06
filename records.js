import { app } from './config.js';
import { addDuration, dateKey, validDate } from './dates.js';

const loan = app.kind === 'loan';
export const categories = loan ? { out: 'Verdim', in: 'Aldım' } : { food: 'Gıda', cosmetic: 'Kozmetik', other: 'Diğer' };
export const MAX_RECORDS = 1000;
export const MAX_BACKUP_BYTES = 2_000_000;

export function validRecord(record) {
  return record && typeof record.id === 'string' && /^[a-z0-9-]{1,70}$/.test(record.id) &&
    typeof record.title === 'string' && record.title.trim() && record.title.length <= 70 &&
    typeof record.detail === 'string' && record.detail.length <= 70 &&
    typeof record.note === 'string' && record.note.length <= 240 && typeof record.remind === 'boolean' &&
    validDate(record.start) && validDate(record.due) && record.due >= record.start &&
    (record.closed === '' || validDate(record.closed)) && Object.hasOwn(categories, record.category) &&
    (loan || addDuration(record.start, record.amount, record.unit) === record.due);
}

export function validRecords(value) {
  return Array.isArray(value) && value.length <= MAX_RECORDS && value.every(validRecord) &&
    new Set(value.map(record => record.id)).size === value.length;
}

export function makeBackup(records) {
  return {
    name: app.key + '-yedek-' + dateKey() + '.json',
    text: JSON.stringify({ app: app.key, version: 1, records })
  };
}

export function readBackup(text) {
  if (new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) throw new Error('Yedek dosyası çok büyük.');
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('JSON dosyası okunamadı.');
  }
  if (data?.app !== app.key || data.version !== 1 || !validRecords(data.records)) {
    throw new Error(app.name + ' uygulamasına ait geçerli bir yedek seç.');
  }
  return data.records.map(({ id, title, detail, note, remind, start, due, closed, category, amount, unit }) =>
    loan ? { id, title, detail, note, remind, start, due, closed, category }
      : { id, title, detail, note, remind, start, due, closed, category, amount, unit });
}

export function mergeRecords(current, imported) {
  const existing = new Set(current.map(record => record.id));
  const added = imported.filter(record => !existing.has(record.id));
  if (current.length + added.length > MAX_RECORDS) throw new Error('Yedek 1000 kayıt sınırını aşıyor.');
  return { records: [...current, ...added], added: added.length, skipped: imported.length - added.length };
}
