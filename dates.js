const DAY = 86_400_000;
const MIN = '2000-01-01';
const MAX = '2100-12-31';
const display = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function dateKey(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

export function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < MIN || value > MAX) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

export function addDuration(start, amount, unit) {
  if (!validDate(start) || !Number.isInteger(amount) || amount < 1 || amount > 730) return '';
  const date = new Date(start + 'T00:00:00Z');
  if (unit === 'months') {
    const day = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + amount);
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
    date.setUTCDate(Math.min(day, lastDay));
  } else if (unit === 'days' || unit === 'weeks') {
    date.setUTCDate(date.getUTCDate() + amount * (unit === 'weeks' ? 7 : 1));
  } else {
    return '';
  }
  const result = date.toISOString().slice(0, 10);
  return validDate(result) ? result : '';
}

export function dayDifference(start, end) {
  return (Date.parse(end) - Date.parse(start)) / DAY;
}

export function formatDate(value) {
  return display.format(new Date(value + 'T00:00:00Z'));
}

export function reminderRules(records) {
  return records.filter(record => record.remind && !record.closed).map(record => ({
    id: record.id, title: record.title, start: record.due
  }));
}
