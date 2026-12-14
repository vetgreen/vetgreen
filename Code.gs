/**
 * VetGreen Central Content API — starter Apps Script backend.
 * Deploy as Web App (Execute as: Me). Configure Script Properties:
 *   VETGREEN_SPREADSHEET_ID = your spreadsheet ID
 *   VETGREEN_SYNC_TOKEN = a long random token
 * The browser sends action + token. IMPORTANT: a token embedded in a public
 * website can be discovered; this is a starter integration, not strong auth.
 * For sensitive business records use Supabase Auth/RLS or a server-side proxy.
 */
function doGet(e) {
  try { return get_(e); } catch (err) { return json_({ success: false, status: 'error', message: String(err && err.message || err) }); }
}
function get_(e) {
  var action = (e && e.parameter && e.parameter.action) || 'ping';
  if (action === 'getSite') {
    var st = readStore_('siteSettings', null);
    return json_({ success: true, site: st && String(st.updated) !== String(e.parameter.since) ? readSite_() : null });
  }
  if (action === 'codeStatus') {
    var sheetOk = true, draft = '';
    try { draft = readChunks_('codeDraft'); } catch (x) { sheetOk = false; }
    var m = draft.match(/^var VERSION = '([^']+)'/m);
    return json_({ success: true, version: VERSION, sheetOk: sheetOk, sheetCode: m ? m[1] : '' });
  }
  if (action === 'geoTest') {
    var tip = validIp_(e.parameter.ip), glog = [];
    if (!tip) return json_({ success: false, message: 'Invalid IP.' });
    var gres = fetchGeo_(tip, glog);
    return json_({ success: true, ip: tip, location: gres.location, network: gres.network, log: glog });
  }
  if (action === 'getDoctors') return json_({ success: true, doctors: JSON.parse(readChunks_('doctors') || '[]') });
  if (action === 'getTicker') return json_({ success: true, ticker: readStore_('ticker', {}) });
  if (action === 'getNotices') return json_({ success: true, notices: publicNotices_() });
  if (action === 'ping') return json_({ success: true, status: 'connected', version: VERSION, answeredBy: 'Central', waiting: 0, serverTime: new Date().toISOString() });
  if (action === 'getWebsiteContent' || action === 'pullCentralSettings') {
    return json_({ success: true, status: 'connected', answeredBy: 'Central', site: readSite_(), settings: readStore_('settings', {}), content: readStore_('websiteContent', {}), fullText: readStore_('fullText', {}), services: readStore_('services', []) });
  }
  return json_({ success: true, status: 'connected', answeredBy: 'Central', service: 'VetGreen Central API', timestamp: new Date().toISOString(), waiting: 0 });
}
function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'trackVisit') { trackVisit_(body.visit || {}); return json_({ success: true }); }
    if (['requestReset', 'resetPassword', 'login'].indexOf(body.action) >= 0) return json_(auth_(body));
    if (!authorized_(body.token)) return json_({ success: false, status: 'error', message: 'Session expired. Unlock again.' });
    if (body.action === 'systemStatus') return json_(systemStatus_());
    if (body.action === 'testEmail') {
      var tp = PropertiesService.getScriptProperties(), to = [mainEmail_(), tp.getProperty('VETGREEN_OPTIONAL_EMAIL') || ''].filter(String);
      try {
        MailApp.sendEmail(to.join(','), 'VetGreen test email', 'Email sending works. Sent at ' + new Date().toISOString());
        var left = ''; try { left = MailApp.getRemainingDailyQuota(); } catch (q) {}
        return json_({ success: true, message: 'Test email sent to ' + to.join(', ') + '.', sentTo: to, quotaLeft: left, answeredBy: 'Central' });
      } catch (mx) { return json_({ success: false, message: 'Email failed: ' + String(mx && mx.message || mx) + ' · In Apps Script editor run setup() once and press Allow (Gmail permission), then Deploy > New version.' }); }
    }
    if (body.action === 'saveOptionalEmail') {
      var opt = String(body.email || '').trim().toLowerCase();
      if (opt && !/^[^@\s,]+@[^@\s,]+\.[^@\s,]+$/.test(opt)) return json_({ success: false, message: 'Invalid email.' });
      PropertiesService.getScriptProperties().setProperty('VETGREEN_OPTIONAL_EMAIL', opt);
      return json_({ success: true, message: 'Optional email saved.' });
    }
    if (body.action === 'addRecords') { addRecords_(body.table, body.rows || []); return json_({ success: true, warning: body.provider === 'supabase' ? supabaseCopy_(body.table, body.rows || []) : '' }); }
    if (body.action === 'saveTicker') { saveTicker_(body.type, body.item || {}); return json_({ success: true }); }
    if (body.action === 'saveDoctors') { writeChunks_('doctors', JSON.stringify(body.doctors || [])); return json_({ success: true }); }
    if (body.action === 'testResetCode') {
      var all = { primary: mainEmail_(), recovery: PropertiesService.getScriptProperties().getProperty('VETGREEN_OPTIONAL_EMAIL') || '' };
      var list = (body.which === 'primary' || body.which === 'recovery' ? [all[body.which]] : [all.primary, all.recovery]).filter(String);
      if (!list.length) return json_({ success: false, message: 'No recovery mail saved. Add it in Profile.' });
      var sample = String(Math.floor(100000 + Math.random() * 900000));
      try { MailApp.sendEmail(list.join(','), 'VetGreen password reset code (TEST)', 'Your code: ' + sample + '\nThis is a SAMPLE for testing. It cannot reset your password.'); }
      catch (mx) { return json_({ success: false, message: 'Email failed: ' + mx.message }); }
      return json_({ success: true, message: 'Sample code sent to ' + list.join(', ') });
    }
    if (body.action === 'getStaff') return json_({ success: true, staff: readStore_('staff', []) });
    if (body.action === 'getProfile') {
      var pr = readStore_('adminProfile', {}), pp = PropertiesService.getScriptProperties();
      pr.email = pp.getProperty('VETGREEN_MAIN_EMAIL') || MAIN_EMAIL;
      pr.optEmail = pp.getProperty('VETGREEN_OPTIONAL_EMAIL') || '';
      return json_({ success: true, profile: pr, serverTime: new Date().toISOString() });
    }
    if (body.action === 'saveProfile') {
      var pw = String(body.password || '');
      if (pw && pw.length < 8) return json_({ success: false, message: 'Password needs at least 8 characters.' });
      var prof = body.profile || {}, mailRe = /^[^@\s,]+@[^@\s,]+\.[^@\s,]+$/;
      var mainE = String(prof.email || '').trim().toLowerCase(), optE = String(prof.optEmail || '').trim().toLowerCase();
      if (mainE && !mailRe.test(mainE)) return json_({ success: false, message: 'Main email is not valid.' });
      if (optE && !mailRe.test(optE)) return json_({ success: false, message: 'Optional email is not valid.' });
      if (mainE && optE && mainE === optE) return json_({ success: false, message: 'Optional email must be different from the main email.' });
      prof.email = mainE; prof.optEmail = optE;
      writeStore_('adminProfile', prof);
      var sp = PropertiesService.getScriptProperties();
      if (mainE) sp.setProperty('VETGREEN_MAIN_EMAIL', mainE); else sp.deleteProperty('VETGREEN_MAIN_EMAIL');
      if (optE) sp.setProperty('VETGREEN_OPTIONAL_EMAIL', optE); else sp.deleteProperty('VETGREEN_OPTIONAL_EMAIL');
      if (pw) { var salt = Utilities.getUuid(); var np = salt + ':' + hash_(pw, salt);
        sp.setProperty('VG_PASS', np);
        var ss = JSON.parse(sp.getProperty('VG_SESSIONS') || '{}');
        if (ss[body.token]) { ss[body.token].p = np; sp.setProperty('VG_SESSIONS', JSON.stringify(ss)); } }
      return json_({ success: true, message: 'Profile saved on server.', savedAt: new Date().toISOString() });
    }
    if (body.action === 'getRecords') {
      var def = TABS[body.table], tab = def && getSheet_().getParent().getSheetByName(def[0]);
      if (!tab || tab.getLastRow() < 2) return json_({ success: true, rows: [] });
      var all = tab.getDataRange().getDisplayValues();
      return json_({ success: true, rows: [all[0]].concat(all.slice(1).slice(-100).reverse()) });
    }
    if (body.action === 'getSheet') { var ss = getSheet_().getParent(); return json_({ success: true, id: ss.getId(), name: ss.getName(), url: ss.getUrl() }); }
    if (body.action === 'setSheet') { setSheet_(String(body.id || '').trim()); return json_({ success: true }); }
    if (body.action === 'getSheetId') return json_({ success: true, id: getSheet_().getParent().getId() });
    if (body.action === 'getCode') return json_({ success: true, code: readChunks_('codeDraft') });
    if (body.action === 'saveCode') { writeChunks_('codeDraft', String(body.code || '')); return json_({ success: true }); }
    if (body.action === 'saveSiteSettings') { writeSite_(body.site || {}); return json_({ success: true }); }
    if (body.action === 'getVisits') {
      purgeVisits();
      var vs = visitSheet_(), total = vs.getLastRow() - 1, n = Math.min(total, 500);
      return json_({ success: true, total: total, visits: n > 0 ? vs.getRange(vs.getLastRow() - n + 1, 1, n, 12).getDisplayValues() : [] });
    }
    var action = body.action || '';
    if (action === 'testPassword') {
      if (!authorized_(body.token)) return json_({ success: false, status: 'error', message: 'Central sync token verification failed.' });
      return json_({ success: true, message: 'Central sync token verified. No user password was transmitted.', answeredBy: 'Central' });
    }
    if (action === 'testLoginSync') {
      if (!authorized_(body.token)) return json_({ success: false, status: 'error', message: 'Central sync token verification failed.' });
      writeStore_('lastLoginSync', { accountEmail: String(body.accountEmail || ''), checkedAt: new Date().toISOString() });
      return json_({ success: true, message: 'Login sync request recorded.', answeredBy: 'Central' });
    }
    if (action === 'pushAccountToCentral') {
      var profile = body.profile || {};
      writeStore_('accountProfile_' + String(body.accountEmail || '').toLowerCase(), profile);
      return json_({ success: true, message: 'Optional account profile fields saved centrally. Passwords are never stored or synced.', answeredBy: 'Central' });
    }
    if (action === 'pullAccountFromCentral') {
      var profileKey = 'accountProfile_' + String(body.accountEmail || '').toLowerCase();
      return json_({ success: true, profile: readStore_(profileKey, {}), message: 'Account profile loaded from Central.', answeredBy: 'Central' });
    }
    if (action === 'syncAllSettings') {
      var allSettings = { provider: body.provider || '', mainUrl: body.mainUrl || '', backupUrl: body.backupUrl || '', spreadsheetId: body.spreadsheetId || '', supabaseUrl: body.supabaseUrl || '', projectRef: body.projectRef || '', updatedAt: new Date().toISOString() };
      writeStore_('settings', allSettings);
      return json_({ success: true, waiting: 0, message: 'All supplied settings saved centrally.', answeredBy: 'Central' });
    }
    if (action === 'vetgreenCentralSync' || action === 'pushCentralSettings') {
      var settings = body.settings || body;
      writeStore_('settings', settings);
      return json_({ success: true, message: 'Central settings saved.' });
    }
    if (action === 'pullCentralSettings') {
      return json_({ success: true, settings: readStore_('settings', {}) });
    }
    if (action === 'publishWebsiteContent') {
      writeStore_('websiteContent', body.content || {});
      if (Array.isArray(body.services)) writeStore_('services', body.services);
      if (body.fullText) writeStore_('fullText', body.fullText);
      appendLog_('Website content published');
      return json_({ success: true, message: 'Website content and activities saved centrally.' });
    }
    if (action === 'publishActivities') {
      writeStore_('services', Array.isArray(body.services) ? body.services : []);
      appendLog_('Activities published');
      return json_({ success: true, message: 'Activities saved centrally.' });
    }
    if (action === 'publishStaffDirectory') {
      writeStore_('staff', Array.isArray(body.staff) ? body.staff : []);
      writeStaffSheet_(Array.isArray(body.staff) ? body.staff : []);
      appendLog_('Staff directory published');
      return json_({ success: true, message: 'Staff directory saved centrally.' });
    }
    if (action === 'testSpreadsheetReadWrite') {
      var sh = getSheet_().getParent().getSheetByName('VetGreen_Test') || getSheet_().getParent().insertSheet('VetGreen_Test');
      sh.getRange('A1').setValue('VetGreen connection test');
      sh.getRange('B1').setValue(new Date());
      SpreadsheetApp.flush();
      return json_({ success: true, message: 'Spreadsheet read/write test passed.', spreadsheetUrl: SpreadsheetApp.getActiveSpreadsheet() ? SpreadsheetApp.getActiveSpreadsheet().getUrl() : '' });
    }
    return json_({ success: false, message: 'Unknown action: ' + action });
  } catch (err) {
    return json_({ success: false, status: 'error', message: String(err && err.message || err) });
  }
}
function authorized_(token) {
  var expected = PropertiesService.getScriptProperties().getProperty('VETGREEN_SYNC_TOKEN');
  if (expected && String(token || '') === expected) return true;
  var s = JSON.parse(PropertiesService.getScriptProperties().getProperty('VG_SESSIONS') || '{}')[String(token || '')];
  return !!s && s.x > Date.now() && s.p === PropertiesService.getScriptProperties().getProperty('VG_PASS');
}
function getSheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('VETGREEN_SPREADSHEET_ID') || 'SHEET_ID';
  if (!id) throw new Error('Set VETGREEN_SPREADSHEET_ID in Apps Script Project Settings > Script Properties.');
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName('VetGreen_Central') || ss.insertSheet('VetGreen_Central');
  if (sh.getLastRow() === 0) sh.appendRow(['Key', 'JSON Value', 'Updated At']);
  return sh;
}
function readStore_(key, fallback) {
  var sh = getSheet_();
  var values = sh.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) if (values[i][0] === key) {
    try { return JSON.parse(values[i][1]); } catch (_) { return fallback; }
  }
  return fallback;
}
function writeStore_(key, value) {
  var sh = getSheet_();
  var values = sh.getDataRange().getValues();
  var row = -1;
  for (var i = 1; i < values.length; i++) if (values[i][0] === key) { row = i + 1; break; }
  var data = [key, JSON.stringify(value), new Date()];
  if (row < 0) sh.appendRow(data); else sh.getRange(row, 1, 1, 3).setValues([data]);
}
function appendLog_(message) {
  var sh = getSheet_();
  sh.appendRow(['LOG', JSON.stringify({ message: message }), new Date()]);
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function visitSheet_() {
  var ss = getSheet_().getParent();
  var sh = ss.getSheetByName('Visitors') || ss.insertSheet('Visitors');
  if (sh.getLastColumn() < 12) sh.getRange(1, 1, 1, 12).setValues([['Time', 'Visitor', 'Menu', 'Language', 'Device', 'Referrer', 'IP', 'URL', 'Browser', 'Location', 'Network', 'Device details']]);
  return sh;
}
function trackVisit_(v) {
  function safe(x) { x = String(x || '').slice(0, 200); return /^[=+\-@]/.test(x) ? "'" + x : x; }
  var g = geoLookup_(v.ip, v.location, v.network);
  visitSheet_().appendRow([new Date(), safe(v.visitor), safe(v.menu), safe(v.language), safe(v.device), safe(v.referrer), safe(g.ip || v.ip), safe(v.url), safe(v.agent), safe(g.location || 'Not detected'), safe(g.network || 'Not detected'), safe(v.deviceInfo)]);
  if (Math.random() < 0.1) { try { purgeVisits(); } catch (e) {} }
}

/* Visitor location / ISP. The browser sends the IP it found; if the browser could not
 * read location or ISP (ad-blocker, API limit), the server looks it up here instead. */
function validIp_(ip) {
  ip = String(ip || '').trim();
  var m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) return [m[1], m[2], m[3], m[4]].every(function (n) { return Number(n) <= 255; }) ? ip : '';
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) && ip.indexOf(':') >= 0 ? ip : '';
}
function geoLookup_(ip, loc, net) {
  var out = { ip: validIp_(ip), location: String(loc || '').trim(), network: String(net || '').trim() };
  if (!out.ip || (out.location && out.network)) return out;
  var cache = CacheService.getScriptCache(), key = 'geo_' + out.ip, g = null;
  try { var hit = cache.get(key); if (hit) g = JSON.parse(hit); } catch (e) {}
  if (!g) {
    g = fetchGeo_(out.ip);
    if (g.location || g.network) { try { cache.put(key, JSON.stringify(g), 21600); } catch (e) {} }
  }
  out.location = out.location || g.location;
  out.network = out.network || g.network;
  return out;
}
function fetchGeo_(ip, log) {
  var res = { location: '', network: '' };
  function J(u) { return JSON.parse(UrlFetchApp.fetch(u, { muteHttpExceptions: true }).getContentText()); }
  function place(a, b, c) { return [a, b, c].filter(function (x) { return x; }).join(', '); }
  var tries = [
    ['ip-api.com', function () { var d = J('http://ip-api.com/json/' + ip + '?fields=status,country,regionName,city,isp,org,as'); return d.status === 'success' ? { location: place(d.city, d.regionName, d.country), network: d.isp || d.org || d.as || '' } : null; }],
    ['ipwho.is', function () { var d = J('https://ipwho.is/' + ip); var c = d.connection || {}; return d.success !== false ? { location: place(d.city, d.region, d.country), network: c.isp || c.org || c.domain || '' } : null; }],
    ['ipinfo.io', function () { var d = J('https://ipinfo.io/' + ip + '/json'); return d.error ? null : { location: place(d.city, d.region, d.country), network: d.org || '' }; }],
    ['ip.sb', function () { var d = J('https://api.ip.sb/geoip/' + ip); return d.ip ? { location: place(d.city, d.region, d.country), network: d.isp || d.organization || '' } : null; }],
    ['geojs.io', function () { var d = J('https://get.geojs.io/v1/ip/geo/' + ip + '.json'); return d.ip ? { location: place(d.city, d.region, d.country), network: d.organization_name || d.organization || '' } : null; }],
    ['ipapi.co', function () { var d = J('https://ipapi.co/' + ip + '/json/'); return d.error ? null : { location: place(d.city, d.region, d.country_name), network: d.org || '' }; }]
  ];
  for (var i = 0; i < tries.length && !(res.location && res.network); i++) {
    try {
      var r = tries[i][1]();
      if (log) log.push(tries[i][0] + ': ' + (r ? (r.location || 'no location') + ' | ISP ' + (r.network || 'none') : 'no data'));
      if (r) { res.location = res.location || r.location; res.network = res.network || r.network; }
    } catch (e) { if (log) log.push(tries[i][0] + ': error ' + String(e.message || e).slice(0, 80)); }
  }
  return res;
}

var TABS = {
  transactions: ['Accounts', ['id', 'transaction_date', 'type', 'category', 'amount', 'description']],
  livestock: ['Livestock', ['id', 'tag', 'animal_type', 'breed', 'gender', 'record_date', 'status', 'weight_kg', 'color_mark', 'purchase_price', 'source', 'health', 'vaccine_date', 'next_vaccine', 'shed', 'milk_litre', 'note']],
  inventory: ['Inventory', ['id', 'item_name', 'category', 'quantity', 'unit', 'purchase_date', 'unit_price', 'total_price', 'supplier', 'supplier_phone', 'expiry_date', 'low_stock', 'location', 'note']],
  notices: ['Notices', ['id', 'publish_date', 'title', 'title_bn', 'body', 'body_bn', 'visibility']]
};
function cell_(x) {
  if (typeof x === 'number') return x;
  x = String(x === null || x === undefined ? '' : x);
  return /^[=+\-@]/.test(x) ? "'" + x : x;
}
function addRecords_(table, rows) {
  var def = TABS[table];
  if (!def) throw new Error('Unknown table: ' + table);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = getSheet_().getParent();
    var sh = ss.getSheetByName(def[0]) || ss.insertSheet(def[0]);
    if (sh.getLastColumn() < def[1].length) sh.getRange(1, 1, 1, def[1].length).setValues([def[1]]);
    var seen = {};
    sh.getRange(1, 1, sh.getLastRow(), 1).getValues().forEach(function (r) { seen[r[0]] = true; });
    rows.forEach(function (r) {
      if (seen[r.id]) return;
      sh.appendRow(def[1].map(function (k) { return cell_(r[k]); }));
      seen[r.id] = true;
    });
    if (table === 'transactions') summary_(ss);
  } finally { lock.releaseLock(); }
}
function summary_(ss) {
  if (ss.getSheetByName('Hisab')) return;
  var sh = ss.insertSheet('Hisab');
  sh.getRange('A1:B3').setValues([
    ['Total income (BDT)', '=SUMIF(Accounts!C:C,"income",Accounts!E:E)'],
    ['Total expense (BDT)', '=SUMIF(Accounts!C:C,"expense",Accounts!E:E)'],
    ['Balance (BDT)', '=B1-B2']]);
  sh.getRange('A5').setValue('By category');
  sh.getRange('A6').setFormula('=IFERROR(QUERY(Accounts!B:E,"select D, sum(E) where C is not null and B is not null group by D pivot C",1),"")');
  sh.getRange('F5').setValue('By month');
  sh.getRange('F6').setFormula('=IFERROR(QUERY(ARRAYFORMULA({IF(Accounts!B2:B="","",TEXT(Accounts!B2:B,"yyyy-mm")),Accounts!C2:C,Accounts!E2:E}),"select Col1, sum(Col3) where Col2 is not null group by Col1 pivot Col2",0),"")');
}
function writeStaffSheet_(staff) {
  var ss = getSheet_().getParent();
  var sh = ss.getSheetByName('Staff') || ss.insertSheet('Staff');
  var keys = ['name', 'role', 'phone', 'email', 'status'];
  var data = [keys].concat(staff.map(function (s) { return keys.map(function (k) { return cell_(s[k]); }); }));
  sh.clearContents();
  sh.getRange(1, 1, data.length, keys.length).setNumberFormat('@').setValues(data);
}

var VERSION = 'VG-SHEET-v36';
var RECOVERY_EMAIL = ''; // type your recovery email between the quotes, then run setRecoveryAndTest

/** Run from the Apps Script editor: saves the recovery email and sends a sample code to both mails. */
function setRecoveryAndTest() {
  var p = PropertiesService.getScriptProperties(), r = RECOVERY_EMAIL.trim().toLowerCase();
  if (r) p.setProperty('VETGREEN_OPTIONAL_EMAIL', r);
  [mainEmail_(), p.getProperty('VETGREEN_OPTIONAL_EMAIL')].filter(String).forEach(function (to) {
    if (!to) return;
    MailApp.sendEmail(to, 'VetGreen password reset code (TEST)', 'Your code: 123456\nSAMPLE only. It cannot reset your password.');
    console.log('Sent to ' + to);
  });
}
var MAIN_EMAIL = 'vetgreen27@gmail.com'; // default; the Profile page can change it (Script Property VETGREEN_MAIN_EMAIL)
function mainEmail_() { return PropertiesService.getScriptProperties().getProperty('VETGREEN_MAIN_EMAIL') || MAIN_EMAIL; }

/** Live server facts for the Admin status panel (only returned to a signed-in admin). */
function systemStatus_() {
  var p = PropertiesService.getScriptProperties(), out = { success: true, answeredBy: 'Central', version: VERSION, serverTime: new Date().toISOString(), waiting: 0 };
  try { getSheet_(); out.sheetOk = true; } catch (e) { out.sheetOk = false; }
  try { out.quotaLeft = MailApp.getRemainingDailyQuota(); } catch (e) { out.quotaLeft = null; }
  out.mailAccount = '';
  try { out.mailAccount = Session.getEffectiveUser().getEmail() || Session.getActiveUser().getEmail() || ''; } catch (e) {}
  if (!out.mailAccount) out.mailAccount = mainEmail_(); // fallback: vetgreen27@gmail.com (or the Profile main email)
  out.mainEmail = mainEmail_();
  out.optEmail = p.getProperty('VETGREEN_OPTIONAL_EMAIL') || '';
  var st = readStore_('siteSettings', null);
  out.siteUpdated = st && st.updated ? String(st.updated) : '';
  return out;
}

/** Run once from the editor before deploying (email permission + test mail). */
function setup() {
  getSheet_();
  UrlFetchApp.fetch('https://www.google.com/generate_204');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'purgeVisits') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('purgeVisits').timeBased().everyHours(1).create();
  MailApp.sendEmail(mainEmail_(), 'VetGreen setup', 'Email sending is working.');
}
function hash_(text, salt) {
  var h = salt + text;
  for (var i = 0; i < 500; i++) h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h + salt, Utilities.Charset.UTF_8));
  return h;
}
function auth_(body) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var props = PropertiesService.getScriptProperties(), cache = CacheService.getScriptCache();
    var optional = props.getProperty('VETGREEN_OPTIONAL_EMAIL') || '';
    var emails = [mainEmail_(), optional].filter(String);
    var email = String(body.email || '').trim().toLowerCase();
    var fail = function (m) { return { success: false, message: m }; };
    if (body.action === 'requestReset') {
      var reply = { success: true, message: 'If the email is registered, a code has been sent (valid 10 minutes).' };
      if (emails.indexOf(email) < 0 || cache.get('cooldown')) return reply;
      var code = String(parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 900000 + 100000);
      cache.put('code', hash_(code, 'reset'), 600);
      cache.put('tries', '0', 600);
      cache.put('cooldown', '1', 60);
      emails.forEach(function (to) {
        try { MailApp.sendEmail(to, 'VetGreen password reset code', 'Your code: ' + code + '\nValid for 10 minutes. Ignore this email if you did not ask for it.'); }
        catch (mx) { console.error(to + ': ' + mx.message); }
      });
      return reply;
    }
    if (body.action === 'resetPassword') {
      var tries = Number(cache.get('tries') || 0), saved = cache.get('code');
      if (!saved || tries >= 5) return fail('Code expired. Request a new one.');
      cache.put('tries', String(tries + 1), 600);
      if (emails.indexOf(email) < 0 || hash_(String(body.code || ''), 'reset') !== saved) return fail('Wrong code.');
      if (String(body.password || '').length < 8) return fail('Password needs at least 8 characters.');
      var salt = Utilities.getUuid();
      props.setProperty('VG_PASS', salt + ':' + hash_(String(body.password), salt));
      cache.remove('code');
      cache.remove('failed');
      return { success: true, message: 'Password saved. Press Unlock.' };
    }
    var stored = props.getProperty('VG_PASS'), failed = Number(cache.get('failed') || 0);
    if (!stored) return fail('No password set. Press "Forgot password?".');
    if (failed >= 10) return fail('Too many attempts. Try again in 15 minutes.');
    var parts = stored.split(':');
    if ((email && emails.indexOf(email) < 0) || hash_(String(body.password || ''), parts[0]) !== parts[1]) {
      cache.put('failed', String(failed + 1), 900);
      return fail('Wrong password or email.');
    }
    var session = Utilities.getUuid();
    var all = JSON.parse(props.getProperty('VG_SESSIONS') || '{}');
    all[session] = { p: stored, x: Date.now() + 7 * 86400000 };
    Object.keys(all).sort(function (a, b) { return all[b].x - all[a].x; }).forEach(function (k, i) { if (i >= 10 || all[k].x < Date.now()) delete all[k]; });
    props.setProperty('VG_SESSIONS', JSON.stringify(all));
    cache.remove('failed');
    return { success: true, session: session };
  } finally { lock.releaseLock(); }
}

/* Each uploaded image gets its own row (a Sheet cell holds at most 50,000 characters). */
function writeSite_(site) {
  Object.keys(site).forEach(function (k) {
    if (String(site[k]).indexOf('data:image') === 0) { writeChunks_('siteImg_' + k, site[k]); site[k] = '@img'; }
  });
  writeStore_('siteSettings', site);
}
function readSite_() {
  var site = readStore_('siteSettings', null);
  if (site) Object.keys(site).forEach(function (k) { if (site[k] === '@img') site[k] = readChunks_('siteImg_' + k); });
  return site;
}

/* Long text is split over several rows. */
function writeChunks_(key, text) {
  var n = Math.ceil(text.length / 40000);
  for (var i = 0; i < n; i++) writeStore_(key + '_' + i, text.substr(i * 40000, 40000));
  writeStore_(key, { parts: n });
}
function readChunks_(key) {
  var head = readStore_(key, null), out = '';
  if (!head || !head.parts) return typeof head === 'string' ? head : '';
  for (var i = 0; i < head.parts; i++) out += readStore_(key + '_' + i, '');
  return out;
}

/* Removes visitor rows older than 72 hours. Runs hourly (see setup). */
function purgeVisits() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = visitSheet_(), last = sh.getLastRow();
    if (last < 2) return;
    var times = sh.getRange(2, 1, last - 1, 1).getValues(), limit = Date.now() - 72 * 3600 * 1000, n = 0;
    while (n < times.length && new Date(times[n][0]).getTime() < limit) n++;
    if (n) sh.deleteRows(2, n);
  } finally { lock.releaseLock(); }
}

/* Switch spreadsheets. Saved settings are copied when the new one has none. */
function setSheet_(id) {
  var next = SpreadsheetApp.openById(id);
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var old = getSheet_();
    var target = next.getSheetByName('VetGreen_Central') || next.insertSheet('VetGreen_Central');
    if (next.getId() !== old.getParent().getId() && target.getLastRow() < 2) {
      var data = old.getDataRange().getValues();
      target.getRange(1, 1, data.length, data[0].length).setValues(data);
    }
    PropertiesService.getScriptProperties().setProperty('VETGREEN_SPREADSHEET_ID', id);
  } finally { lock.releaseLock(); }
}

/* OPTIONAL: copy records to Supabase (storage only). Script Properties: SUPABASE_URL, SUPABASE_SERVICE_KEY.
 * The secret key stays here in Apps Script; never put it in the website. */
function supabaseCopy_(table, rows) {
  var p = PropertiesService.getScriptProperties(), url = p.getProperty('SUPABASE_URL'), key = p.getProperty('SUPABASE_SERVICE_KEY');
  if (!url || !key) return 'Supabase not configured in Script Properties (saved to Sheet only).';
  if (!TABS[table]) return 'Unknown table.';
  var headers = { apikey: key, Prefer: 'resolution=ignore-duplicates,return=minimal' };
  if (key.indexOf('eyJ') === 0) headers.Authorization = 'Bearer ' + key;
  try {
    for (var i = 0; i < rows.length; i++) {
      var row = {};
      Object.keys(rows[i]).forEach(function (k) { if (rows[i][k] !== '' && rows[i][k] !== null) row[k] = rows[i][k]; });
      var r = UrlFetchApp.fetch(url.replace(/\/+$/, '') + '/rest/v1/' + table + '?on_conflict=id', { method: 'post', contentType: 'application/json', headers: headers, payload: JSON.stringify(row), muteHttpExceptions: true });
      if (r.getResponseCode() >= 300) return 'Supabase HTTP ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 150);
    }
    return '';
  } catch (err) { return 'Supabase: ' + err.message; }
}
function publicNotices_() {
  var tab = getSheet_().getParent().getSheetByName('Notices');
  if (!tab || tab.getLastRow() < 2) return [];
  var all = tab.getDataRange().getDisplayValues(), head = all.shift();
  return all.map(function (r) { var o = {}; head.forEach(function (k, i) { o[k] = r[i]; }); return o; })
    .filter(function (o) { return o.visibility === 'public'; }).reverse().slice(0, 6);
}

/* Scrolling Maintenance / Notice / Sponsor lines on the front page. */
function saveTicker_(type, item) {
  if (['maintenance', 'notice', 'sponsor'].indexOf(type) < 0) throw new Error('Unknown ticker type.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var all = readStore_('ticker', {});
    all[type] = { text: String(item.text || '').slice(0, 500), link: String(item.link || '').slice(0, 300), on: item.on === true, bg: hex_(item.bg), color: hex_(item.color), updated: Date.now() };
    writeStore_('ticker', all);
  } finally { lock.releaseLock(); }
}
function hex_(c) { return /^#[0-9a-f]{6}$/i.test(String(c || '')) ? String(c) : ''; }


/** Run ONCE from the Apps Script editor: deletes visitor records older than 72 hours, every hour, automatically. */
function setupAutoPurge() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'purgeVisits') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('purgeVisits').timeBased().everyHours(1).create();
}
