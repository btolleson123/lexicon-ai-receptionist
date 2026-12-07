// Screening line +1 470-712-3437 (Protected: only Twilio can call it).
//
// 1. Lexi's transfers: ElevenLabs dials this number and sends a 2-digit staff code. We ring that person with a
//    whisper ("Lexicon call for X. Press 1 to accept..."). If they don't press 1, the caller goes back to the main
//    line, and /init tells Lexi to take a message (last_screen in Sync says who didn't pick up).
// 2. Partner line: a person dialing this number directly sends no code. If their number is a staff cell AND the
//    carrier verified it (STIR/SHAKEN "A"), we flag the call in Sync (partner_<10 digits>) so /init puts Lexi in
//    partner mode. Everyone else hears "Hold one second". Either way the call goes to the main line with the
//    caller's own number.
const dir = require(Runtime.getFunctions()['directory'].path);
const BASE = '/screen';
const VOICE = { voice: 'Polly.Joanna' };
const VERIFIED_A = /^TN-Validation-Passed-A/;

exports.handler = async function (context, event, callback) {
  const t = new Twilio.twiml.VoiceResponse();
  const step = event.step || 'start';
  const fromLexi = event.From === dir.MAIN || event.From === dir.SCREEN;

  if (step === 'start') {
    if (!fromLexi) {
      const code = dir.codeForPhone(event.From);
      const trusted = !!code && VERIFIED_A.test(event.StirVerstat || '');
      console.log('partner line: ' + (code ? dir.STAFF[code].first : 'unknown caller') + ', trusted ' + trusted);
      if (trusted) {
        try { await dir.writeDoc(context, 'partner_' + dir.last10(event.From), { code: code, sid: event.CallSid, at: Date.now() }, 300); }
        catch (e) { console.log('partner flag error', e.message); }
        // A carrier-verified staff cell is a person dialing in, never a Lexi transfer, so skip the digit wait.
        t.dial(dir.MAIN); // no callerId, so the main line sees the caller's own number
        return callback(null, t);
      }
    }
    // Lexi sends the code right away; a person sends nothing, so wait only briefly for them.
    t.gather({ numDigits: 2, timeout: fromLexi ? 8 : 3, action: BASE + '?step=route', actionOnEmptyResult: true });
    t.redirect(BASE + '?step=route');

  } else if (step === 'route') {
    const s = dir.STAFF[event.Digits];
    if (s) {
      const d = t.dial({ timeout: 25, callerId: dir.SCREEN, action: BASE + '?step=result&who=' + event.Digits });
      d.number({ url: BASE + '?step=whisper&who=' + event.Digits }, s.cell);
    } else if (fromLexi) {
      t.redirect(BASE + '?step=back');
    } else {
      const flag = await dir.readDoc(context, 'partner_' + dir.last10(event.From));
      if (!(flag && flag.sid === event.CallSid)) t.say(VOICE, 'Hold one second.');
      t.dial(dir.MAIN); // no callerId, so the main line sees the caller's own number
    }

  } else if (step === 'whisper') {
    const s = dir.STAFF[event.who];
    const g = t.gather({ numDigits: 1, timeout: 8, action: BASE + '?step=accept' });
    g.say(VOICE, 'Lexicon call for ' + (s ? s.first : 'you') + '. Press 1 to accept, or press 2 to ask Lexi to take a message.');
    t.hangup();

  } else if (step === 'accept') {
    if (event.Digits !== '1') t.hangup(); // empty TwiML on 1 connects the call

  } else if (step === 'result') {
    if (event.DialBridged === 'true') {
      t.hangup();
    } else {
      const s = dir.STAFF[event.who];
      if (s) {
        try { await dir.writeDoc(context, 'last_screen', { who: s.first, full: s.full, at: Date.now() }, 600); }
        catch (e) { console.log('last_screen error', e.message); }
      }
      t.redirect(BASE + '?step=back');
    }

  } else if (step === 'back') {
    // Back to Lexi on the main line. The screening number as caller ID tells /init it's a returned call.
    t.dial({ callerId: dir.SCREEN }, dir.MAIN);
  }
  return callback(null, t);
};
