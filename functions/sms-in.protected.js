// Incoming texts to Lexi's Partners Only Number (+14707123437) (Protected: only Twilio's signed webhook can call it).
// Set as the "Lexi staff notifications" Messaging Service's incoming-message webhook.
// Every text is forwarded to Brian's cell from the same number, with the sender's name if they're on staff.
// Opt-out/help keywords (STOP, HELP, START...) are handled by Twilio's opt-out management, so they're not forwarded.
const dir = require(Runtime.getFunctions()['directory'].path);
const FORWARD_TO = '+16787787373'; // Brian Tolleson
const KEYWORDS = /^(stop|stopall|unsubscribe|cancel|end|quit|optout|revoke|help|info|start|yes|unstop)$/i;

exports.handler = function (context, event, callback) {
  const twiml = new Twilio.twiml.MessagingResponse();
  const body = String(event.Body || '').trim();
  const from = String(event.From || '');
  const media = parseInt(event.NumMedia || '0', 10) > 0 ? ' [includes a picture or file]' : '';
  if (KEYWORDS.test(body)) {
    console.log('sms-in: keyword, not forwarded');
    return callback(null, twiml);
  }
  const code = dir.codeForPhone(from);
  const who = code ? dir.STAFF[code].full + ' (' + from + ')' : from;
  twiml.message({ to: FORWARD_TO, from: event.To }, ('Text to Lexi from ' + who + ': ' + body + media).slice(0, 1500));
  console.log('sms-in: forwarded text from ' + from);
  return callback(null, twiml);
};
