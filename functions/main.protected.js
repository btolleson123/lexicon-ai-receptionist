// Main line +1 470-408-3100 (Protected: only Twilio can call it).
// Plays the intro (music + "Lexicon Strategies" voiceover), then hands the call to Lexi on ElevenLabs.
// Calls coming back from the screening line skip the intro; a 1-second pause keeps Lexi's first words from being clipped.
const dir = require(Runtime.getFunctions()['directory'].path);
const ELEVENLABS = 'https://api.us.elevenlabs.io/twilio/inbound_call';
const INTRO = 'https://lexicon-reception-8618.twil.io/frank-over-intro_v3-trim.mp3'; // v2-boom_vo-1.0s.mp3 trimmed to 6.5s (rollback: frank-over-intro_v2-boom_vo-1.0s.mp3)

exports.handler = function (context, event, callback) {
  const t = new Twilio.twiml.VoiceResponse();
  if (event.From === dir.SCREEN) t.pause({ length: 1 });
  else t.play(INTRO);
  t.redirect({ method: 'POST' }, ELEVENLABS);
  return callback(null, t);
};
