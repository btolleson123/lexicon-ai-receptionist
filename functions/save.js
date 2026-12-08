// save_message relay (Public: Lexi's save_message tool posts here during a call).
// Forwards the message to the Airtable webhook (env AIRTABLE_WEBHOOK_URL), whose automation stores it in
// Call Messages and emails the person it's for. For "Transferred" entries we also keep the caller's details
// for 10 minutes (Sync last_transfer) so Lexi doesn't re-ask them if the staff member doesn't pick up.
// Only accepted during a live call on Lexi's main number (call_sid comes from ElevenLabs' system__call_sid).
// Text alerts: a "Message" (not transfers, sales or wrong numbers) is also texted to the person it's for, from
// Lexi's Partners Only Number via the "Lexi staff notifications" Messaging Service (A2P campaign CM0e9deb...),
// but only if Airtable Partners "Notify by" includes SMS AND the person has a ticked SMS Opt-ins record.
// Their first text says they're signed up and how to opt out (Twilio handles STOP/HELP replies itself).
const https = require('https');
const dir = require(Runtime.getFunctions()['directory'].path);
const CALL_TYPES = ['Message', 'Transferred', 'Sales / solicitation', 'Wrong number / hang-up'];
const URGENCIES = ['Normal', 'Urgent', 'Reporter on deadline'];

const BASE_ID = 'appmAPCeSjXd9UYBv';
const SMS_SERVICE = 'MG11e969327450c030ead95467a23ad5b6';
const PARTNERS = { table: 'tbltktvYA2UeqYf43', notify: 'fld7zB5Ep0rdQiSZ9', active: 'fldkDas58KPH3VFB6', phones: ['fldSak1Hhe6UEdAUq', 'fldyiLNOZ3RL49tpw'] };
const OPTINS = { table: 'tblLhxpOGw8fwzfCg', mobile: 'fldKd0r6AAQ0pY3ek', agreed: 'fldFDZyJHZK5gR50d' };

function clean(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, max); }

function postJson(url, obj) {
  return new Promise(function (resolve) {
    const body = JSON.stringify(obj);
    const u = new URL(url);
    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, function (res) {
      res.resume();
      res.on('end', function () { resolve(res.statusCode); });
    });
    req.on('error', function () { resolve(0); });
    req.setTimeout(8000, function () { req.destroy(); resolve(0); });
    req.write(body); req.end();
  });
}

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
    req.setTimeout(5000, function () { req.destroy(new Error('Airtable timeout')); });
  });
}
async function rows(token, table) {
  const data = await getJson('https://api.airtable.com/v0/' + BASE_ID + '/' + table + '?returnFieldsByFieldId=true&pageSize=100', token);
  return data.records || [];
}
function txt(x) { return x == null ? '' : Array.isArray(x) ? x.map(txt).join(', ') : typeof x === 'object' ? (x.name || '') : String(x); }

// Mobile number to text for this staff code, or '' if they haven't chosen SMS or haven't opted in.
async function smsNumberFor(token, code) {
  const cell = dir.last10(dir.STAFF[code].cell);
  const both = await Promise.all([rows(token, PARTNERS.table), rows(token, OPTINS.table)]);
  const p = both[0].find(function (r) { return PARTNERS.phones.some(function (f) { return dir.last10(txt(r.fields[f])) === cell; }); });
  if (!p || !p.fields[PARTNERS.active] || !/\bSMS\b/.test(txt(p.fields[PARTNERS.notify]))) return '';
  const mobile = dir.last10(txt(p.fields[PARTNERS.phones[0]])) || cell;
  const ok = both[1].some(function (r) { return r.fields[OPTINS.agreed] === true && dir.last10(txt(r.fields[OPTINS.mobile])) === mobile; });
  return ok ? '+1' + mobile : '';
}

async function textAlert(context, code, msg) {
  try {
    if (!context.AIRTABLE_TOKEN) return 'no token';
    const to = await smsNumberFor(context.AIRTABLE_TOKEN, code);
    if (!to) return 'not opted in';
    const tag = msg.urgency === 'Normal' ? '' : (msg.urgency === 'Urgent' ? 'URGENT ' : 'REPORTER ON DEADLINE ');
    let body = tag + 'Phone message for ' + dir.STAFF[code].first + ' from ' + msg.caller_name +
      (msg.organization ? ' (' + msg.organization + ')' : '') +
      '. Callback: ' + (msg.callback_number || msg.caller_id || 'not given') + '.' +
      (msg.reason ? ' Re: ' + msg.reason.slice(0, 220) : '');
    const welcomed = 'sms_welcomed_' + code;
    const first = !(await dir.readDoc(context, welcomed));
    body = 'Lexi: ' + body + (first ? "\n\nYou're signed up for Lexicon call alerts from Lexi. Msg freq varies. Reply STOP to opt out, HELP for help." : '');
    const m = await context.getTwilioClient().messages.create({ messagingServiceSid: SMS_SERVICE, to: to, body: body });
    if (first) await dir.writeDoc(context, welcomed, { at: Date.now() }, 0);
    return 'sent ' + m.sid;
  } catch (e) { return 'error ' + e.message; }
}

exports.handler = async function (context, event, callback) {
  const call = await dir.liveCall(context, event.call_sid);
  if (!call || call.to !== dir.MAIN) {
    console.log('save rejected: no live call');
    return callback(null, { ok: false, result: 'Could not save. Apologize and offer to try again.' });
  }
  const code = dir.codeForName(event.for_person);
  const msg = {
    for_person: code ? dir.STAFF[code].full : 'Abbie Tanner', // unknown names go to Abbie, as the prompt says
    caller_name: clean(event.caller_name, 100) || 'Not given',
    organization: clean(event.organization, 150),
    callback_number: clean(event.callback_number, 30),
    reason: clean(event.reason, 2000),
    urgency: URGENCIES.indexOf(event.urgency) >= 0 ? event.urgency : 'Normal',
    call_type: CALL_TYPES.indexOf(event.call_type) >= 0 ? event.call_type : 'Message',
    caller_id: clean(call.from, 30)
  };
  if (msg.call_type === 'Transferred') {
    try { await dir.writeDoc(context, 'last_transfer', Object.assign({ at: Date.now() }, msg), 600); }
    catch (e) { console.log('last_transfer error', e.message); }
  }
  const textFor = dir.codeForName(msg.for_person);
  const results = await Promise.all([
    postJson(context.AIRTABLE_WEBHOOK_URL, msg),
    msg.call_type === 'Message' && textFor ? textAlert(context, textFor, msg) : Promise.resolve('n/a')
  ]);
  const status = results[0];
  console.log('save: ' + msg.call_type + ' for ' + msg.for_person + ', airtable ' + status + ', sms ' + results[1]);
  return callback(null, { ok: status >= 200 && status < 300 });
};
