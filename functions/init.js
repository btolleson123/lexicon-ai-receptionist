// Conversation initiation webhook (Public: ElevenLabs calls it when a call reaches Lexi).
// Returns every dynamic variable Lexi's prompt uses. A variable missing here makes calls fail, so add new
// variables here BEFORE publishing a prompt that uses them.
// ElevenLabs sends caller_id, called_number, call_sid, agent_id and conversation_id.
// Anything beyond the defaults is only returned for a live Twilio call on Lexi's main number.
const dir = require(Runtime.getFunctions()['directory'].path);
const GREETING = "Hello. This is Lexicon. I'm Lexi. How can I direct your call?";

exports.handler = async function (context, event, callback) {
  const vars = {
    staff_code: 'ww01', // default; the update_state tool sets the real code before each transfer
    returned_call: 'no', returned_for: '', returned_for_full: '', returned_opening: '',
    prev_caller_name: '', prev_organization: '', prev_callback: '', prev_reason: '',
    partner_mode: 'no', partner_name: '', partner_opening: '',
    opening_line: GREETING // Lexi's exact first words; set below for returned calls and the partner line
  };
  const call = await dir.liveCall(context, event.call_sid);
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
  console.log('init: ' + (vars.returned_call === 'yes' ? 'returned call for ' + (vars.returned_for || '?') : vars.partner_mode === 'yes' ? 'partner line' : 'normal') + (call ? ' (' + call.status + ')' : ' (no live call)'));
  return callback(null, { type: 'conversation_initiation_client_data', dynamic_variables: vars });
};
