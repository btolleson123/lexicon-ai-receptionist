// Shared settings and helpers for the Lexicon AI receptionist ("Lexi").
// Private function: the internet can't reach it. Other functions load it with
//   const dir = require(Runtime.getFunctions()['directory'].path);
// Staff codes 01-15 are also used in Lexi's ElevenLabs update_state tool (ww01..ww15). Keep them in sync.

const MAIN = '+14704083100';   // Lexi's main number
const SCREEN = '+14707123437'; // screening line for transfers; also the partner line

const STAFF = {
  '01': { first: 'Abbie', full: 'Abbie Tanner', cell: '+16789973408' },
  '02': { first: 'Tam', full: 'Tamara Horton', cell: '+14789571399', aliases: ['tam horton', 'tam'] },
  '03': { first: 'Brian', full: 'Brian Tolleson', cell: '+16787787373' },
  '04': { first: 'Polly', full: 'Polly McKinney', cell: '+16784275945' },
  '05': { first: 'Sheryl', full: 'Sheryl Golub', cell: '+13017751536' },
  '06': { first: 'Ryan', full: 'Ryan Roemerman', cell: '+15153718355' },
  '07': { first: 'Lisa', full: 'Lisa Benjamin', cell: '+14703329396' },
  '08': { first: 'Sarah', full: 'Sarah Weston', cell: '+13344159795' },
  '09': { first: 'Bryan', full: 'Bryan Leavoy', cell: '+14043332146' },
  '10': { first: 'Dave', full: 'Dave Huddleston', cell: '+14047193078' },
  '11': { first: 'Tori', full: 'Tori Cooper', cell: '+13106838531' },
  '12': { first: 'Stephanie', full: 'Stephanie Cooper', cell: '+14046675959' },
  '13': { first: 'Lori', full: 'Lori Geary', cell: '+17702652769' },
  '14': { first: 'Billy', full: 'Billy Linville', cell: '+14044327242' },
  '15': { first: 'Wendy', full: 'Wendy Tiegreen', cell: '+16785700341', aliases: ['wendy white tiegreen', 'wendy tigreen', 'wendy white tigreen', 'wendy white'] }
};

function last10(n) { return String(n || '').replace(/\D/g, '').slice(-10); }

// Staff code for a phone number, or ''.
function codeForPhone(n) {
  const d = last10(n);
  if (d.length !== 10) return '';
  return Object.keys(STAFF).find(function (k) { return last10(STAFF[k].cell) === d; }) || '';
}

// Staff code for a name such as "Tamara Horton", "Tamara (Tam) Horton" or "Tam", or ''.
function norm(s) {
  return String(s || '').toLowerCase().replace(/\([^)]*\)|["']/g, ' ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
}
function codeForName(name) {
  const n = norm(name);
  if (!n) return '';
  const codes = Object.keys(STAFF);
  const exact = codes.find(function (k) { return norm(STAFF[k].full) === n || (STAFF[k].aliases || []).indexOf(n) >= 0; });
  if (exact) return exact;
  const parts = n.split(' ');
  const firstLast = codes.filter(function (k) {
    const f = norm(STAFF[k].full).split(' ');
    return f[0] === parts[0] && f[f.length - 1] === parts[parts.length - 1];
  });
  if (firstLast.length === 1) return firstLast[0];
  const firstOnly = codes.filter(function (k) { return norm(STAFF[k].full).split(' ')[0] === n; });
  return firstOnly.length === 1 ? firstOnly[0] : '';
}

// Twilio Sync documents (default service) for short-lived call state.
function docs(context) { return context.getTwilioClient().sync.v1.services('default').documents; }
async function readDoc(context, name, maxAgeMs) {
  try {
    const data = (await docs(context)(name).fetch()).data || {};
    if (maxAgeMs && !(data.at && Date.now() - data.at < maxAgeMs)) return null;
    return data;
  } catch (e) { return null; }
}
async function writeDoc(context, name, data, ttlSecs) {
  try { await docs(context)(name).update({ data: data, ttl: ttlSecs }); }
  catch (e) { await docs(context).create({ uniqueName: name, data: data, ttl: ttlSecs }); }
}

// The Twilio call, if it exists and hasn't ended; otherwise null. (A call that has just been connected
// can still report "ringing" for a moment, so that counts as live too.)
// Public functions use this to check a request belongs to a live call on Lexi's numbers.
async function liveCall(context, sid) {
  if (!/^CA[0-9a-f]{32}$/.test(String(sid || ''))) return null;
  try {
    const c = await context.getTwilioClient().calls(sid).fetch();
    if (c.status === 'in-progress' || c.status === 'ringing') return c;
    console.log('liveCall: ' + sid + ' is ' + c.status);
    return null;
  } catch (e) { console.log('liveCall error: ' + e.message); return null; }
}

module.exports = { MAIN, SCREEN, STAFF, last10, codeForPhone, codeForName, readDoc, writeDoc, liveCall };
