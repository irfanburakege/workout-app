/**
 * Bridge between the Workout app and the "Hybrid Workout Plan-2" sheet.
 * Paste into Extensions > Apps Script of that sheet. Set a script property TOKEN (any long random text).
 * GET  -> returns Plan, Options, Block and Rules, and Session Log (read only).
 * POST -> appends one session's rows to Session Log. Each session id is written once only.
 */
const LOG_TAB = 'Session Log';

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function tokenOk_(t) {
  const want = PropertiesService.getScriptProperties().getProperty('TOKEN');
  return !!want && t === want;
}
function tab_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  return sh ? sh.getDataRange().getDisplayValues() : [];
}
// Session Log with dates as yyyy-MM-dd, whatever the sheet's date format is.
function log_() {
  const sh = SpreadsheetApp.getActive().getSheetByName(LOG_TAB);
  if (!sh) return [];
  const range = sh.getDataRange(), raw = range.getValues(), shown = range.getDisplayValues();
  const tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  return shown.map(function (row, i) {
    const v = raw[i][0];
    if (v instanceof Date) row[0] = Utilities.formatDate(v, tz, 'yyyy-MM-dd');
    return row;
  });
}

function doGet(e) {
  if (!tokenOk_(e.parameter.token)) return out_({ ok: false, error: 'wrong token' });
  return out_({ ok: true, plan: tab_('Plan'), options: tab_('Options'), rules: tab_('Block and Rules'), log: log_() });
}

function doPost(e) {
  let body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'bad request' }); }
  if (!tokenOk_(body.token)) return out_({ ok: false, error: 'wrong token' });
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const props = PropertiesService.getScriptProperties();
    const key = 'session_' + String(body.id || '').replace(/[^\w-]/g, '').slice(0, 60);
    if (props.getProperty(key)) return out_({ ok: true, duplicate: true });
    const sh = SpreadsheetApp.getActive().getSheetByName(LOG_TAB);
    if (!sh) return out_({ ok: false, error: 'no Session Log tab' });
    const rows = (body.rows || []).map(function (r) {
      const row = r.slice(0, 11);
      while (row.length < 11) row.push('');
      // Keep text like "+5" or "-2" from being read as a formula.
      return row.map(function (v) { return (typeof v === 'string' && /^[=+\-@]/.test(v)) ? "'" + v : v; });
    });
    if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, 11).setValues(rows);
    props.setProperty(key, new Date().toISOString());
    return out_({ ok: true, added: rows.length });
  } finally {
    lock.releaseLock();
  }
}
