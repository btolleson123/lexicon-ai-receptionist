// Conversation initiation webhook (Public: ElevenLabs calls it when a call reaches Lexi).
// Returns every dynamic variable Lexi's prompt uses. A variable missing here makes calls fail, so add new
// variables here BEFORE publishing a prompt that uses them.
// ElevenLabs sends caller_id, called_number, call_sid, agent_id and conversation_id.
// Anything beyond the defaults is only returned for a live Twilio call on Lexi's main number.
const dir = require(Runtime.getFunctions()['directory'].path);
const https = require('https');

// ---- Office hours (Eastern time): Mon-Fri 9:00am-6:30pm, minus closures in Airtable "Office Closures". ----
const TZ = 'America/New_York';
const OPEN_MIN = 9 * 60, CLOSE_MIN = 18 * 60 + 30;
const CLOSURES = 'tbljfNfU3rOuG1UJ9';
const F = { from: 'fldErQTFpMDLZSn5W', reopens: 'fldhMODv7zGxyFAoO', says: 'fldUtZreuD1kAgQOW', active: 'fldo8tP7WNUd4SeaY' };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Eastern wall-clock parts for an instant.
function et(d) {
  const p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', weekday: 'short' })
    .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
  return { y: +p.year, m: +p.month, d: +p.day, min: (+p.hour) * 60 + (+p.minute), dow: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday) };
}
// The instant of an Eastern wall-clock time (handles daylight saving).
function etInstant(y, m, d, min) {
  const guess = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60);
  const w = et(new Date(guess));
  const off = (Date.UTC(w.y, w.m - 1, w.d, Math.floor(w.min / 60), w.min % 60) - guess);
  return new Date(guess - off);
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
    req.setTimeout(1500, function () { req.destroy(new Error('Airtable timeout')); });
  });
}
// Closures are cached for 5 minutes in a warm container so most calls don't wait on Airtable.
let cache = { at: 0, list: null };
async function closures(token) {
  if (!token) return [];
  if (cache.list && Date.now() - cache.at < 5 * 60 * 1000) return cache.list;
  try {
    const f = encodeURIComponent('AND({Active}, IS_AFTER({Reopens}, NOW()))');
    const data = await getJson('https://api.airtable.com/v0/appmAPCeSjXd9UYBv/' + CLOSURES + '?returnFieldsByFieldId=true&pageSize=100&filterByFormula=' + f, token);
    const list = (data.records || []).map(function (r) {
      return { from: new Date(r.fields[F.from]), to: new Date(r.fields[F.reopens]), says: String(r.fields[F.says] || '').trim() };
    }).filter(function (c) { return !isNaN(c.from) && !isNaN(c.to); });
    cache = { at: Date.now(), list: list };
    return list;
  } catch (e) { console.log('closures error: ' + e.message); return []; }
}
async function officeHours(token, now) {
  now = now || new Date();
  const list = await closures(token);
  const inClosure = function (t) { return list.find(function (c) { return c.from <= t && t < c.to; }); };
  const n = et(now);
  // Next opening: first weekday 9:00am after now that isn't inside a closure.
  let reopen = null;
  for (let i = 0; i < 60 && !reopen; i++) {
    const day = et(new Date(Date.UTC(n.y, n.m - 1, n.d + i, 12)));
    if (day.dow === 0 || day.dow === 6) continue;
    const t = etInstant(day.y, day.m, day.d, OPEN_MIN);
    if (t > now && !inClosure(t)) reopen = t;
  }
  const closure = inClosure(now);
  let status, note;
  if (closure) { status = 'closed'; note = 'the office is closed' + (closure.says ? ' ' + closure.says : ' today'); }
  else if (n.dow === 0 || n.dow === 6) { status = 'weekend'; note = 'the office is closed for the weekend'; }
  else if (n.min < OPEN_MIN) { status = 'before_open'; note = "the office hasn't opened yet this morning"; }
  else if (n.min >= CLOSE_MIN) { status = 'after_close'; note = n.dow === 5 ? 'the office has already closed for the weekend' : 'the office has already closed for the day'; }
  else status = 'open';
  let when = 'when the office opens';
  if (reopen) {
    const r = et(reopen);
    const days = Math.round((Date.UTC(r.y, r.m - 1, r.d) - Date.UTC(n.y, n.m - 1, n.d)) / 86400000);
    when = days === 0 ? 'this morning at 9' : days === 1 ? 'tomorrow morning' : days < 7 ? DAYS[r.dow] + ' morning' : DAYS[r.dow] + ', ' + MONTHS[r.m - 1] + ' ' + r.d;
  }
  return { office_status: status, office_note: status === 'open' ? '' : note, office_reopens: status === 'open' ? '' : when };
}
const GREETING = "Hello. This is Lexicon Strategies. I'm Lexi. How can I direct your call?";

exports.officeHours = officeHours; // for local tests
exports.handler = async function (context, event, callback) {
  const vars = {
    staff_code: 'ww01', // default; the update_state tool sets the real code before each transfer
    returned_call: 'no', returned_for: '', returned_for_full: '', returned_opening: '',
    prev_caller_name: '', prev_organization: '', prev_callback: '', prev_reason: '',
    partner_mode: 'no', partner_name: '', partner_opening: '',
    opening_line: GREETING, // Lexi's exact first words; set below for returned calls and the partner line
    office_status: 'open', office_note: '', office_reopens: '' // set below from office hours
  };
  // Office hours and the live-call lookup run at the same time to keep the pause before Lexi short.
  const both = await Promise.all([officeHours(context.AIRTABLE_TOKEN), dir.liveCall(context, event.call_sid)]);
  Object.assign(vars, both[0]);
  const call = both[1];
  const onMain = !!call && call.to === dir.MAIN;

  if (event.caller_id === dir.SCREEN) {
    // A transfer the staff member didn't take, coming back to Lexi.
    vars.returned_call = 'yes';
    const verified = onMain && call.from === dir.SCREEN;
    const scr = verified ? (await dir.readDoc(context, 'last_screen', 10 * 60 * 1000)) || {} : {};
    const tr = verified ? (await dir.readDoc(context, 'last_transfer', 10 * 60 * 1000)) || {} : {};
    const trFirst = tr.for_person ? String(tr.for_person).split(' ')[0] : '';
    vars.returned_for = scr.who || trFirst;
    vars.returned_for_full = scr.full || tr.for_person || '';
    vars.prev_caller_name = tr.caller_name && tr.caller_name !== 'Not given' ? tr.caller_name : '';
    vars.prev_organization = tr.organization || '';
    vars.prev_callback = tr.callback_number || '';
    vars.prev_reason = tr.reason || '';
    const who = vars.returned_for || 'they';
    const verb = vars.returned_for ? "wasn't" : "weren't";
    // Spoken by Lexi herself (prompt "Returned call check") so it isn't clipped.
    vars.returned_opening = (vars.prev_caller_name && vars.prev_callback)
      ? "I'm sorry, " + who + ' ' + verb + ' able to pick up. Would you like to add anything, or should I just let ' + (vars.returned_for || 'them') + ' know you called?'
      : "I'm sorry, " + who + ' ' + verb + " able to pick up. I'd be happy to take a message.";
  } else if (onMain) {
    // Partner line: only when /screen flagged this number for a live, carrier-verified call to the screening line.
    // Lexi then asks for the PIN; messages come only from /partner after the PIN checks out.
    const digits = dir.last10(event.caller_id);
    const flag = digits.length === 10 ? await dir.readDoc(context, 'partner_' + digits, 2 * 60 * 1000) : null;
    if (flag && flag.code && dir.STAFF[flag.code]) {
      const leg = await dir.liveCall(context, flag.sid);
      if (leg && leg.to === dir.SCREEN && dir.last10(leg.from) === digits && dir.last10(call.from) === digits) {
        const first = dir.STAFF[flag.code].first;
        vars.partner_mode = 'yes';
        vars.partner_name = first;
        vars.partner_opening = 'Hey ' + first + ", it's Lexi. Tell me your PIN.";
      }
    }
  }
  if (vars.returned_call === 'yes') vars.opening_line = vars.returned_opening;
  else if (vars.partner_mode === 'yes') vars.opening_line = vars.partner_opening;
  console.log('init: ' + vars.office_status + ', ' + (vars.returned_call === 'yes' ? 'returned call for ' + (vars.returned_for || '?') : vars.partner_mode === 'yes' ? 'partner line' : 'normal') + (call ? ' (' + call.status + ')' : ' (no live call)'));
  return callback(null, { type: 'conversation_initiation_client_data', dynamic_variables: vars });
};
