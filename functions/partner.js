// Partner line PIN check and message readout (Public: Lexi's check_partner_pin tool posts here).
// Answers only when ALL of these hold:
//  1. the request belongs to a live call on Lexi's main number from this caller (call_sid from ElevenLabs),
//  2. /screen flagged this caller's number for a live, carrier-verified call to the screening line,
//  3. the PIN matches the "Phone PIN" column in the Airtable Partners table (3 wrong tries locks this call).
// Messages come straight from Airtable Call Messages (last 7 days), so edits and reassignments there show up.
// Airtable is read with a read-only token in env AIRTABLE_TOKEN.
const https = require('https');
const dir = require(Runtime.getFunctions()['directory'].path);
const BASE_ID = 'appmAPCeSjXd9UYBv';
const PARTNERS = { table: 'tbltktvYA2UeqYf43', pin: 'fldtDdyMN153QJ0or', phones: ['fldSak1Hhe6UEdAUq', 'fldyiLNOZ3RL49tpw'] };
const MESSAGES = { table: 'tblJiyZzKjbnPKWPD', caller: 'fld48RSRJzRFvp0rC', org: 'flddIJFNw1PMIHCKj', callback: 'fldf3tDwEt3d3yrue',
  reason: 'fldY5p0sC1HwJiBeJ', urgency: 'fldJMp11290ObZHaY', type: 'fldPSmBZv7UFcdyZy', forPerson: 'fldwTqinw2SqcVpjQ', received: 'fldwmnfKtovolSItF' };
const WEEK_MS = 7 * 24 * 3600 * 1000;
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const NOT_RECOGNIZED = 'Caller not recognized. Do not read any messages.';

function getJson(url, token) {
  return new Promise(function (resolve, reject) {
    const req = https.get(url, { headers: { Authorization: 'Bearer ' + token } }, function (res) {
      let body = '';
      res.on('data', function (c) { body += c; });
      res.on('end', function () {
        if (res.statusCode !== 200) return reject(new Error('Airtable HTTP ' + res.statusCode));
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.setTimeout(6000, function () { req.destroy(new Error('Airtable timeout')); });
  });
}

// All records of a table (field IDs as keys), optionally filtered by an Airtable formula.
async function airtableRecords(token, table, formula) {
  const out = [];
  let offset = '';
  for (let page = 0; page < 10; page++) {
    const url = 'https://api.airtable.com/v0/' + BASE_ID + '/' + table + '?returnFieldsByFieldId=true&pageSize=100' +
      (formula ? '&filterByFormula=' + encodeURIComponent(formula) : '') + (offset ? '&offset=' + encodeURIComponent(offset) : '');
    const data = await getJson(url, token);
    (data.records || []).forEach(function (r) { out.push(r); });
    if (!data.offset) break;
    offset = data.offset;
  }
  return out;
}

function txt(x) {
  if (x == null) return '';
  if (Array.isArray(x)) return x.map(txt).join(', ');
  if (typeof x === 'object') return x.name || '';
  return String(x);
}

async function pinFor(token, code) {
  const want = dir.last10(dir.STAFF[code].cell);
  const rows = await airtableRecords(token, PARTNERS.table);
  const row = rows.find(function (r) { return PARTNERS.phones.some(function (f) { return dir.last10(txt(r.fields[f])) === want; }); });
  const pin = row ? txt(row.fields[PARTNERS.pin]).replace(/\D/g, '') : '';
  return pin.length >= 4 ? pin : '';
}

async function messagesFor(token, code) {
  const rows = await airtableRecords(token, MESSAGES.table, "IS_AFTER(CREATED_TIME(), DATEADD(NOW(), -8, 'days'))");
  const out = [];
  rows.forEach(function (r) {
    const f = r.fields || {};
    const type = txt(f[MESSAGES.type]);
    if (type === 'Transferred' || /wrong number/i.test(type)) return;
    if (dir.codeForName(txt(f[MESSAGES.forPerson])) !== code) return;
    const at = Date.parse(txt(f[MESSAGES.received])) || Date.parse(r.createdTime);
    if (!at || Date.now() - at >= WEEK_MS) return;
    out.push({ at: at, caller: txt(f[MESSAGES.caller]), org: txt(f[MESSAGES.org]), callback: txt(f[MESSAGES.callback]),
      reason: txt(f[MESSAGES.reason]), urgency: txt(f[MESSAGES.urgency]), type: type });
  });
  return out.sort(function (a, b) { return a.at - b.at; });
}

function spoken(m, i) {
  const d = new Date(m.at);
  const day = d.toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
  return 'Message ' + (i + 1) + ', ' + day + ' at ' + time + '. From: ' + (m.caller || 'name not given') +
    (m.org ? ', ' + m.org : '') + '. Callback number: ' + (m.callback || 'not given') + '.' +
    (m.urgency && !/normal/i.test(m.urgency) ? ' Urgency: ' + m.urgency + '.' : '') +
    (/sales/i.test(m.type) ? ' (Sales call.)' : '') + ' Message: ' + (m.reason || 'none') + '.';
}

exports.handler = async function (context, event, callback) {
  const no = function (why) { console.log('partner denied: ' + why); return callback(null, { ok: false, result: why }); };
  const digits = dir.last10(event.caller_id);
  if (digits.length !== 10) return no(NOT_RECOGNIZED);

  const call = await dir.liveCall(context, event.call_sid);
  if (!call || call.to !== dir.MAIN || dir.last10(call.from) !== digits) return no(NOT_RECOGNIZED);
  const flagName = 'partner_' + digits;
  const flag = await dir.readDoc(context, flagName, 30 * 60 * 1000);
  if (!flag || !dir.STAFF[flag.code]) return no(NOT_RECOGNIZED);
  const leg = await dir.liveCall(context, flag.sid);
  if (!leg || leg.to !== dir.SCREEN || dir.last10(leg.from) !== digits) return no(NOT_RECOGNIZED);

  const tries = flag.tries || 0;
  if (tries >= 3) return no('Too many wrong PINs. Do not read any messages. Offer to take a message or connect them with Abbie.');
  if (!context.AIRTABLE_TOKEN) return no("Can't check PINs right now. Do not read any messages. Apologize and offer to connect them with Abbie.");

  let pin;
  try { pin = await pinFor(context.AIRTABLE_TOKEN, flag.code); }
  catch (e) { console.log(e.message); return no("Can't check PINs right now. Do not read any messages. Apologize and offer to connect them with Abbie."); }
  if (!pin || String(event.pin || '').replace(/\D/g, '') !== pin) {
    flag.tries = tries + 1;
    try { await dir.writeDoc(context, flagName, flag, 1800); } catch (e) { console.log('tries update error', e.message); }
    return no(flag.tries >= 3
      ? 'Wrong PIN, and no tries left. Do not read any messages. Offer to take a message or connect them with Abbie.'
      : 'Wrong PIN. Ask them to try again.');
  }

  let items;
  try { items = await messagesFor(context.AIRTABLE_TOKEN, flag.code); }
  catch (e) {
    console.log(e.message);
    return callback(null, { ok: true, say_next: "Thanks. I can't pull up your messages right now, sorry. What else can I do for you?", message_count: 0, messages: [] });
  }
  const n = items.length;
  const count = n <= 10 ? WORDS[n] : String(n);
  const sayNext = n === 0
    ? "Thanks. I haven't received any phone messages for you this week. What can I do for you?"
    : "Thanks. You've gotten " + count + ' phone message' + (n === 1 ? '' : 's') + ' in the last week. Would you like me to read ' + (n === 1 ? 'it' : 'them') + '?';
  console.log('partner ok: ' + dir.STAFF[flag.code].first + ', ' + n + ' messages');
  return callback(null, { ok: true, partner: dir.STAFF[flag.code].full, say_next: sayNext, message_count: n, messages: items.map(spoken) });
};
