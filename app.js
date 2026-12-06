import { app } from './config.js';
import { addDuration, dateKey, dayDifference, formatDate, reminderRules } from './dates.js';
import { categories, makeBackup, MAX_BACKUP_BYTES, MAX_RECORDS, mergeRecords, readBackup, validRecord, validRecords } from './records.js';

const $ = selector => document.querySelector(selector);
const native = globalThis.DaybookAndroid;
const loan = app.kind === 'loan';
const storageKey = app.key + '/1';
const editor = $('#editor');
const form = $('#entry');
const fields = form.elements;
const remove = $('#remove');
const backup = $('#backup');
const filters = $('#filters');
const dueFilter = $('#due-filter');
const categoryFilter = $('#category-filter');
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const isoBounds = ' min="2000-01-01" max="2100-12-31"';
let records = [];
let archive = false;
let editing = null;
let renewing = null;
let editorTrigger = null;
let removeId = '';
let storageError = false;
let noticeTimer;
let postponed = {};
let backupChunks = [];

function readRecords() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
    if (!validRecords(data)) throw new Error('invalid store');
    records = data;
  } catch {
    storageError = true;
    notice('Kayıtlar okunamadı. Tarayıcının depolama ayarını kontrol et ve sayfayı yenile.', { persistent: true });
  }
}

function notice(message, { persistent = false, undo } = {}) {
  clearTimeout(noticeTimer);
  const feedback = $('#feedback');
  const button = $('#undo');
  $('#notice').textContent = message;
  feedback.hidden = false;
  button.hidden = !undo;
  button.onclick = undo || null;
  if (!persistent) noticeTimer = setTimeout(() => { feedback.hidden = true; }, undo ? 12000 : 4500);
}

function save(next) {
  if (storageError) return false;
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    notice('Kayıt yazılamadı. Cihazda yer açıp yeniden dene.', { persistent: true });
    return false;
  }
  records = next;
  syncNotifications();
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
  const due = archive ? 'all' : dueFilter.value;
  const category = categoryFilter.value;
  const visible = source.filter(record => {
    if (category !== 'all' && record.category !== category) return false;
    const days = dayDifference(now, record.due);
    if ((due === 'late' && days >= 0) || (due === 'week' && (days < 0 || days > 7))) return false;
    return !search || [record.title, summaryText(record), record.note]
      .some(value => value.toLocaleLowerCase('tr-TR').includes(search));
  });
  dueFilter.closest('label').hidden = archive;
  filters.hidden = records.length === 0;
  $('#count').textContent = visible.length + ' kayıt';
  $('#active').setAttribute('aria-pressed', String(!archive));
  $('#archive').setAttribute('aria-pressed', String(archive));

  if (visible.length) {
    $('#list').innerHTML = visible.map(record => rowHtml(record, now)).join('');
  } else {
    $('#list').innerHTML = '<div class="empty"><p>' +
      escape(search ? 'Aramana uygun kayıt yok.' : due !== 'all' || category !== 'all'
        ? 'Bu filtrelere uygun kayıt yok.' : archive ? app.archiveEmpty : app.empty) + '</p></div>';
  }

  const next = active.find(record => record.due >= now);
  const late = active.filter(record => record.due < now).length;
  const week = active.filter(record => record.due >= now && dayDifference(now, record.due) <= 7).length;
  $('#show-late').textContent = loan ? late + ' geciken iade' : late + ' süresi dolan';
  $('#show-week').textContent = week + ' kayıt · 7 gün içinde';
  $('#show-late').hidden = late === 0;
  $('#show-week').hidden = week === 0;
  const nextTiming = next && timing(next, now);
  $('#next-content').innerHTML = next ? '<span class="tag ' + nextTiming.tone + '">' + escape(nextTiming.text) +
    '</span><p class="next-name">' + escape(next.title) + '</p><time datetime="' + next.due + '">' +
    escape(formatDate(next.due)) + '</time>' : '<p class="muted">Yaklaşan tarih yok.</p>';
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
    '</button><button type="button" data-action="edit">Düzenle</button>' +
    (loan ? '' : '<button type="button" data-action="renew">Yeniden açtım</button>') +
    '<button type="button" data-action="remove">Sil</button></div></article>';
}

function showEditor(record = null, trigger = $('#add'), renew = false) {
  if (storageError) return;
  if ((!record || renew) && records.length >= MAX_RECORDS) return notice('1000 kayıt sınırına ulaştın.');
  editing = renew ? null : record;
  renewing = renew ? record : null;
  editorTrigger = trigger;
  form.reset();
  $('#editor-title').textContent = renew ? 'Yeni açılış kaydı' : record ? 'Kaydı düzenle' : 'Yeni kayıt';
  $('#error').textContent = '';
  fields.title.value = record?.title ?? '';
  fields.start.value = editing?.start ?? dateKey();
  fields.category.value = record?.category ?? Object.keys(categories)[0];
  fields.note.value = record?.note ?? '';
  fields.remind.checked = record?.remind ?? true;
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
  (editorTrigger?.isConnected ? editorTrigger : $('#add')).focus({ preventScroll: true });
  editing = null;
  renewing = null;
  editorTrigger = null;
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
  const wasRenewed = Boolean(renewing);
  const next = editing ? records.map(item => item.id === record.id ? record : item) : [
    ...records.map(item => item.id === renewing?.id && !item.closed ? { ...item, closed: dateKey() } : item),
    record
  ];
  if (save(next)) {
    archive = Boolean(record.closed);
    clearFilters();
    closeEditor();
    render();
    const saved = $('#list').querySelector('[data-id="' + record.id + '"] [data-action="edit"]');
    if (saved) saved.focus({ preventScroll: true });
    notice(wasRenewed ? 'Yeni açılış kaydedildi. Önceki kayıt arşivde.' : 'Kayıt kaydedildi.');
  }
}

function handleRecord(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || storageError) return;
  const record = records.find(item => item.id === button.closest('[data-id]').dataset.id);
  if (!record) return;
  if (button.dataset.action === 'edit') return showEditor(record, button);
  if (button.dataset.action === 'renew') return showEditor(record, button, true);
  if (button.dataset.action === 'remove') {
    removeId = record.id;
    $('#remove-name').textContent = record.title;
    remove.returnValue = 'cancel';
    remove.showModal();
    return;
  }
  const closed = record.closed ? '' : dateKey();
  if (save(records.map(item => item.id === record.id ? { ...item, closed } : item))) {
    if (editing?.id === record.id || renewing?.id === record.id) closeEditor();
    render();
    (archive ? $('#archive') : $('#active')).focus({ preventScroll: true });
    notice(closed ? 'Kayıt arşive taşındı.' : 'Kayıt yeniden açıldı.', { undo: () => {
      const next = records.map(item => item.id === record.id && item.closed === closed ? { ...item, closed: record.closed } : item);
      if (save(next)) {
        render();
        (archive ? $('#archive') : $('#active')).focus({ preventScroll: true });
        notice('İşlem geri alındı.');
      }
    } });
  }
}

function clearFilters() {
  $('#search').value = '';
  dueFilter.value = 'all';
  categoryFilter.value = 'all';
}

function showDueFilter(value) {
  archive = false;
  clearFilters();
  dueFilter.value = value;
  render();
  dueFilter.focus();
}

function updateControls() {
  for (const id of ['#add', '#export-backup', '#import-backup']) $(id).disabled = storageError;
}

function exportBackup() {
  const { name, text } = makeBackup(records);
  if (native) {
    native.saveBackup(name, text);
    return;
  }
  const href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const download = Object.assign(document.createElement('a'), { href, download: name });
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
  $('#backup-result').textContent = 'Yedek indirmeye hazır.';
}

function importBackup(text) {
  try {
    const merged = mergeRecords(records, readBackup(text));
    if (merged.added && !save(merged.records)) throw new Error('Kayıt eklenemedi.');
    render();
    $('#backup-result').textContent = merged.added + ' kayıt eklendi.' +
      (merged.skipped ? ' ' + merged.skipped + ' mevcut kayıt korundu.' : '');
  } catch (error) {
    $('#backup-result').textContent = error.message;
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
    ? '<label>İade günü<input type="date" name="due" required' + isoBounds + '></label>' +
      '<div class="presets" role="group" aria-label="Ödünç tarihinden sonra">' +
      '<button class="quiet" type="button" data-days="7">1 hafta</button>' +
      '<button class="quiet" type="button" data-days="14">2 hafta</button>' +
      '<button class="quiet" type="button" data-days="30">30 gün</button></div>'
    : '<label for="amount">Ambalajdaki süre</label><div class="duration"><input type="number" id="amount" name="amount" min="1" max="730" required aria-describedby="duration-help">' +
      '<select name="unit" aria-label="Süre birimi"><option value="days">Gün</option><option value="weeks">Hafta</option><option value="months">Ay</option></select></div>' +
      '<p id="duration-help" class="helper">Üreticinin açıldıktan sonrası için belirttiği süreyi gir.</p><output id="computed" for="amount"></output>';
  if (!loan) $('#intro').insertAdjacentHTML('afterend', '<p class="guidance">Ambalajdaki son kullanma tarihi ve saklama talimatları geçerlidir.</p>');

  $('#category-label').textContent = loan ? 'Ödünç yönü' : 'Ürün türü';
  categoryFilter.insertAdjacentHTML('beforeend', options);
  readRecords();
  updateControls();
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
  filters.addEventListener('change', render);
  $('#show-late').addEventListener('click', () => showDueFilter('late'));
  $('#show-week').addEventListener('click', () => showDueFilter('week'));
  $('#deadline').addEventListener('click', event => {
    const preset = event.target.closest('[data-days]');
    if (preset) {
      const due = addDuration(fields.start.value, Number(preset.dataset.days), 'days');
      if (due) {
        fields.due.value = due;
        $('#error').textContent = '';
      } else $('#error').textContent = 'Önce geçerli bir ödünç tarihi seç.';
    }
  });
  $('#open-backup').addEventListener('click', () => {
    $('#backup-result').textContent = '';
    backup.showModal();
  });
  $('#export-backup').addEventListener('click', exportBackup);
  $('#import-backup').addEventListener('click', () => {
    if (native) native.pickBackup();
    else $('#backup-file').click();
  });
  $('#backup-file').addEventListener('change', async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Yedek dosyası çok büyük.');
      importBackup(await file.text());
    } catch (error) {
      $('#backup-result').textContent = error.message;
    }
  });
  window.daybookBackupChunk = (first, last, chunk) => {
    if (first) backupChunks = [];
    backupChunks.push(chunk);
    if (last) {
      importBackup(backupChunks.join(''));
      backupChunks = [];
    }
  };
  window.daybookBackupResult = message => { $('#backup-result').textContent = message; };
  $('#active').addEventListener('click', () => { archive = false; render(); });
  $('#archive').addEventListener('click', () => { archive = true; render(); });
  $('#list').addEventListener('click', handleRecord);
  form.addEventListener('submit', submit);
  form.addEventListener('input', renderDuration);
  remove.addEventListener('close', () => {
    if (remove.returnValue !== 'delete') return;
    if (save(records.filter(record => record.id !== removeId))) {
      if (editing?.id === removeId || renewing?.id === removeId) closeEditor();
      render();
      (archive ? $('#archive') : $('#active')).focus({ preventScroll: true });
      notice('Kayıt silindi.');
    }
  });
  window.addEventListener('focus', render);
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === storageKey) {
      storageError = false;
      readRecords();
      updateControls();
      if (!editor.hidden) closeEditor();
      syncNotifications();
      render();
    }
  });
  render();
}

init();
