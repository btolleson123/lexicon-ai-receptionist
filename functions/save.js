// save_message relay (Public: Lexi's save_message tool posts here during a call).
// Forwards the message to the Airtable webhook (env AIRTABLE_WEBHOOK_URL), whose automation stores it in
// Call Messages and emails the person it's for. For "Transferred" entries we also keep the caller's details
// for 10 minutes (Sync last_transfer) so Lexi doesn't re-ask them if the staff member doesn't pick up.
// Only accepted during a live call on Lexi's main number (call_sid comes from ElevenLabs' system__call_sid).
const https = require('https');
const dir = require(Runtime.getFunctions()['directory'].path);
const CALL_TYPES = ['Message', 'Transferred', 'Sales / solicitation', 'Wrong number / hang-up'];
const URGENCIES = ['Normal', 'Urgent', 'Reporter on deadline'];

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
  const status = await postJson(context.AIRTABLE_WEBHOOK_URL, msg);
  console.log('save: ' + msg.call_type + ' for ' + msg.for_person + ', airtable ' + status);
  return callback(null, { ok: status >= 200 && status < 300 });
};
