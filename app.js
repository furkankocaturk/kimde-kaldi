import { app } from './config.js';
import { addDuration, dateKey, dayDifference, formatDate, reminderRules, validDate } from './dates.js';

const $ = selector => document.querySelector(selector);
const native = globalThis.DaybookAndroid;
const loan = app.kind === 'loan';
const storageKey = app.key + '/1';
const editor = $('#editor');
const form = $('#entry');
const fields = form.elements;
const remove = $('#remove');
const categories = loan ? { out: 'Verdim', in: 'Aldım' } : { food: 'Gıda', cosmetic: 'Kozmetik', other: 'Diğer' };
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const isoBounds = ' min="2000-01-01" max="2100-12-31"';
let records = [];
let archive = false;
let editing = null;
let removeId = '';
let storageError = false;
let noticeTimer;
let postponed = {};

function validRecord(record) {
  return record && typeof record.id === 'string' && /^[a-z0-9-]{1,70}$/.test(record.id) &&
    typeof record.title === 'string' && record.title.trim() && record.title.length <= 70 &&
    typeof record.detail === 'string' && record.detail.length <= 70 &&
    typeof record.note === 'string' && record.note.length <= 240 && typeof record.remind === 'boolean' &&
    validDate(record.start) && validDate(record.due) && record.due >= record.start &&
    (record.closed === '' || validDate(record.closed)) && Object.hasOwn(categories, record.category) &&
    (loan || addDuration(record.start, record.amount, record.unit) === record.due);
}

function readRecords() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(data) || data.length > 1000 || !data.every(validRecord) ||
      new Set(data.map(record => record.id)).size !== data.length) throw new Error('invalid store');
    records = data;
  } catch {
    storageError = true;
    notice('Kayıtlar okunamadı. Tarayıcının depolama ayarını kontrol et ve sayfayı yenile.', true);
  }
}

function notice(message, persistent = false) {
  clearTimeout(noticeTimer);
  $('#notice').textContent = message;
  if (!persistent) noticeTimer = setTimeout(() => { $('#notice').textContent = ''; }, 4500);
}

function save(next) {
  if (storageError) return false;
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    notice('Kayıt yazılamadı. Cihazda yer açıp yeniden dene.', true);
    return false;
  }
  records = next;
  syncNotifications();
  render();
  return true;
}

function syncNotifications() {
  if (!native || storageError) return;
  native.updateReminders(JSON.stringify(reminderRules(records)));
  refreshNotifications();
}

function refreshNotifications() {
  if (!native) return;
  postponed = JSON.parse(native.postponedReminders());
  $('#notifications').textContent = native.remindersEnabled() ? 'Bildirim ayarları' : 'Bildirimleri aç';
}

function summaryText(record) {
  if (!loan) return categories[record.category];
  return categories[record.category] + ' · ' + record.detail;
}

function timing(record, today) {
  const days = dayDifference(today, record.due);
  if (days < 0) return { text: app.overdue, tone: 'late' };
  if (days === 0) return { text: 'Bugün', tone: 'today' };
  if (days === 1) return { text: 'Yarın', tone: 'today' };
  return { text: days + ' gün kaldı', tone: '' };
}

function render() {
  const now = dateKey();
  const search = $('#search').value.trim().toLocaleLowerCase('tr-TR');
  const active = records.filter(record => !record.closed).sort((a, b) => a.due.localeCompare(b.due));
  const source = archive
    ? records.filter(record => record.closed).sort((a, b) => b.closed.localeCompare(a.closed))
    : active;
  const visible = source.filter(record => !search || [record.title, summaryText(record), record.note]
    .some(value => value.toLocaleLowerCase('tr-TR').includes(search)));
  $('#count').textContent = visible.length + ' kayıt';
  $('#active').setAttribute('aria-pressed', String(!archive));
  $('#archive').setAttribute('aria-pressed', String(archive));

  if (visible.length) {
    $('#list').innerHTML = visible.map(record => rowHtml(record, now)).join('');
  } else {
    $('#list').innerHTML = '<div class="empty"><p>' +
      escape(search ? 'Aramana uygun kayıt yok.' : archive ? app.archiveEmpty : app.empty) + '</p></div>';
  }

  const next = active[0];
  const late = active.filter(record => record.due < now).length;
  $('#next-heading').textContent = late ? (loan ? 'Geciken iadeler' : 'Süresi dolanlar') : 'Sıradaki tarih';
  const nextTiming = next && timing(next, now);
  $('#next-content').innerHTML = next ? '<span class="tag ' + nextTiming.tone + '">' + escape(late ? late + ' kayıt' : nextTiming.text) +
    '</span><p class="next-name">' + escape(next.title) + '</p><time datetime="' + next.due + '">' +
    escape(formatDate(next.due)) + '</time>' : '<p class="muted">Takip edilen tarih yok.</p>';
}

function rowHtml(record, today) {
  const state = timing(record, today);
  const snooze = postponed[record.id + '@' + record.due];
  const snoozeText = snooze > Date.now()
    ? '<p class="muted">Bildirim ' + escape(new Date(snooze).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })) + ' tarihine ertelendi.</p>'
    : '';
  const change = record.closed ? app.reopen : app.close;
  return '<article class="row" data-id="' + record.id + '"><div class="row-main">' +
    '<div><h3>' + escape(record.title) + '</h3><p class="muted">' + escape(summaryText(record)) + '</p></div>' +
    '<div class="row-date"><time datetime="' + record.due + '">' + escape(formatDate(record.due)) + '</time>' +
    (record.closed ? '' : '<span class="tag ' + state.tone + '">' + escape(state.text) + '</span>') + '</div></div>' +
    '<p class="record-meta">' + escape(app.dateLabel) + ' · ' + escape(formatDate(record.start)) +
    (record.closed ? ' · Kapatıldı: ' + escape(formatDate(record.closed)) : '') + '</p>' +
    (record.note ? '<p class="record-note">' + escape(record.note) + '</p>' : '') +
    snoozeText + '<div class="row-actions"><button type="button" class="row-complete" data-action="toggle">' + escape(change) +
    '</button><button type="button" data-action="edit">Düzenle</button><button type="button" data-action="remove">Sil</button></div></article>';
}

function showEditor(record = null) {
  if (storageError) return;
  if (!record && records.length >= 1000) return notice('1000 kayıt sınırına ulaştın.');
  editing = record;
  form.reset();
  $('#editor-title').textContent = record ? 'Kaydı düzenle' : 'Yeni kayıt';
  $('#error').textContent = '';
  fields.title.value = record?.title ?? '';
  fields.start.value = record?.start ?? dateKey();
  fields.category.value = record?.category ?? Object.keys(categories)[0];
  fields.note.value = record?.note ?? '';
  fields.remind.checked = record?.remind ?? Boolean(native);
  if (loan) {
    fields.detail.value = record?.detail ?? '';
    fields.due.value = record?.due ?? dateKey();
  } else {
    fields.amount.value = record?.amount ?? '';
    fields.unit.value = record?.unit ?? 'days';
    renderDuration();
  }
  $('#next').hidden = true;
  editor.hidden = false;
  fields.title.focus({ preventScroll: true });
  editor.scrollIntoView({ block: 'nearest' });
}

function closeEditor() {
  editor.hidden = true;
  $('#next').hidden = false;
  const previous = editing && document.querySelector('[data-id="' + editing.id + '"] [data-action="edit"]');
  (previous || $('#add')).focus({ preventScroll: true });
  editing = null;
}

function renderDuration() {
  if (loan) return;
  const due = addDuration(fields.start.value, Number(fields.amount.value), fields.unit.value);
  $('#computed').textContent = due ? app.dueLabel + ' · ' + formatDate(due) : '';
}

function submit(event) {
  event.preventDefault();
  const raw = Object.fromEntries(new FormData(form));
  const record = {
    id: editing?.id ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''),
    title: raw.title.trim(), category: raw.category, start: raw.start,
    due: loan ? raw.due : addDuration(raw.start, Number(raw.amount), raw.unit),
    detail: loan ? raw.detail.trim() : '', note: raw.note.trim(),
    remind: fields.remind.checked, closed: editing?.closed ?? ''
  };
  if (!loan) Object.assign(record, { amount: Number(raw.amount), unit: raw.unit });
  if (!record.title || (loan && !record.detail)) {
    $('#error').textContent = loan ? 'Eşya ve kişi adını yaz.' : 'Ürün adını yaz.';
    return;
  }
  if (!validRecord(record)) {
    $('#error').textContent = loan ? 'İade günü ödünç tarihinden önce olamaz.' : 'Geçerli bir açılış tarihi ve kullanım süresi gir.';
    return;
  }
  const next = editing ? records.map(item => item.id === record.id ? record : item) : [...records, record];
  if (save(next)) {
    archive = Boolean(record.closed);
    $('#search').value = '';
    closeEditor();
    render();
    notice('Kayıt kaydedildi.');
  }
}

function handleRecord(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || storageError) return;
  const record = records.find(item => item.id === button.closest('[data-id]').dataset.id);
  if (!record) return;
  if (button.dataset.action === 'edit') return showEditor(record);
  if (button.dataset.action === 'remove') {
    removeId = record.id;
    $('#remove-name').textContent = record.title;
    remove.returnValue = 'cancel';
    remove.showModal();
    return;
  }
  const closed = record.closed ? '' : dateKey();
  if (save(records.map(item => item.id === record.id ? { ...item, closed } : item))) {
    if (editing?.id === record.id) closeEditor();
    (archive ? $('#archive') : $('#active')).focus({ preventScroll: true });
    notice(closed ? 'Kayıt kapatıldı.' : 'Kayıt yeniden açıldı.');
  }
}

function init() {
  document.title = app.name;
  $('#brand').textContent = app.name;
  $('#page-title').textContent = app.heading;
  $('#list-heading').textContent = app.listing;
  $('#active').textContent = app.active;
  $('#archive').textContent = app.archive;
  $('#intro').textContent = app.intro;
  $('#title-label').textContent = app.titleLabel;
  fields.title.placeholder = app.titleHint;
  $('#date-label').textContent = app.dateLabel;
  const options = Object.entries(categories).map(([value, label]) => '<option value="' + value + '">' + label + '</option>').join('');
  $('#specific').innerHTML = '<label>' + (loan ? 'Ödünç yönü' : 'Ürün türü') + '<select name="category">' + options + '</select></label>' +
    (loan ? '<label>Kişi<input name="detail" maxlength="70" placeholder="Ör. Deniz" required></label>' : '');
  $('#deadline').innerHTML = loan
    ? '<label>İade günü<input type="date" name="due" required' + isoBounds + '></label>'
    : '<label for="amount">Ambalajdaki süre</label><div class="duration"><input type="number" id="amount" name="amount" min="1" max="730" required aria-describedby="duration-help">' +
      '<select name="unit" aria-label="Süre birimi"><option value="days">Gün</option><option value="weeks">Hafta</option><option value="months">Ay</option></select></div>' +
      '<p id="duration-help" class="helper">Üreticinin açıldıktan sonrası için belirttiği süreyi gir.</p><output id="computed" for="amount"></output>';
  if (!loan) $('#intro').insertAdjacentHTML('afterend', '<p class="guidance">Ambalajdaki son kullanma tarihi ve saklama talimatları geçerlidir.</p>');

  readRecords();
  if (storageError) $('#add').disabled = true;
  if (native) {
    $('#notifications').hidden = false;
    $('#reminder-field').hidden = false;
    syncNotifications();
    refreshNotifications();
    $('#notifications').addEventListener('click', () => native.requestReminderAccess());
    window.addEventListener('daybook-reminders-change', () => { refreshNotifications(); render(); });
  }
  $('#add').addEventListener('click', () => showEditor());
  $('#cancel').addEventListener('click', closeEditor);
  $('#search').addEventListener('input', render);
  $('#active').addEventListener('click', () => { archive = false; render(); });
  $('#archive').addEventListener('click', () => { archive = true; render(); });
  $('#list').addEventListener('click', handleRecord);
  form.addEventListener('submit', submit);
  form.addEventListener('input', renderDuration);
  remove.addEventListener('close', () => {
    if (remove.returnValue !== 'delete') return;
    if (save(records.filter(record => record.id !== removeId))) {
      if (editing?.id === removeId) closeEditor();
      (archive ? $('#archive') : $('#active')).focus({ preventScroll: true });
      notice('Kayıt silindi.');
    }
  });
  window.addEventListener('focus', render);
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === storageKey) {
      storageError = false;
      readRecords();
      $('#add').disabled = storageError;
      if (!editor.hidden) closeEditor();
      syncNotifications();
      render();
    }
  });
  render();
}

init();
