# Lexicon AI receptionist ("Lexi")

Lexi answers Lexicon Strategies' phone line. She takes messages, screens transfers to staff, and runs a private partner line.

## How a call flows

| Piece | Where it lives | What it does |
|---|---|---|
| Main number +1 470-408-3100 | Twilio, voice webhook `/main` | Plays the intro, then hands the call to the ElevenLabs agent |
| ElevenLabs agent "Lexicon AI Receptionist" | ElevenLabs (`agent_9201m96gyc82ea1asd5j1p9sgh7w`) | The conversation itself. Prompt in `elevenlabs/system_prompt.md` |
| `/init` | Twilio Functions | Conversation-start webhook: returns the dynamic variables Lexi's prompt uses |
| `/save` | Twilio Functions | Lexi's `save_message` tool. Forwards to the Airtable webhook, which logs to Call Messages and emails the person |
| Screening number +1 470-712-3437 | Twilio, voice webhook `/screen` | Transfers: rings staff with a press-1 whisper, else back to Lexi. Also the partner line |
| `/partner` | Twilio Functions | Lexi's `check_partner_pin` tool: checks the PIN and reads that partner's last-week messages from Airtable |
| `directory` (private) | Twilio Functions | Shared staff list, numbers and helpers |
| Airtable base "Lexicon AI Receptionist" (`appmAPCeSjXd9UYBv`) | Airtable | Partners (directory, emails, PINs) and Call Messages |

## Deploying

Twilio Functions service `lexicon-reception` (domain `lexicon-reception-8618.twil.io`). Today changes are pasted into the
Twilio console editor, saved, then **Deploy All**. File names show each function's visibility:
`*.protected.js` = Protected (Twilio-signed requests only), `*.private.js` = Private, plain `.js` = Public.

## Environment variables (set in Twilio, never committed)

- `AIRTABLE_TOKEN`: Airtable personal access token, read-only (`data.records:read`), this base only.
- `AIRTABLE_WEBHOOK_URL`: the Airtable automation webhook that logs and emails messages.
- "Add my Twilio Credentials" is on, so functions can use `context.getTwilioClient()`.

## Security model

- `/main` and `/screen` are Protected: only Twilio can call them.
- `/init`, `/save` and `/partner` must be Public because ElevenLabs calls them. Each one checks the request belongs to a
  call that is in progress right now on Lexi's main number (`call_sid` from ElevenLabs, checked against the Twilio API).
  Nothing beyond defaults is returned or saved otherwise.
- Partner line: caller ID must be a staff cell, verified by the carrier (STIR/SHAKEN "A"), on a live call to the
  screening number, plus a 4-digit PIN from Airtable (3 tries per call). The main number never recognizes caller IDs.
- Short-lived call state lives in Twilio Sync with expiry: `partner_<number>` (5 min, 30 with PIN tries),
  `last_screen` and `last_transfer` (10 min).

## Rules learned the hard way

- Any dynamic variable the prompt uses must be returned by `/init` before the prompt is published, or calls fail.
- New Twilio assets upload as Protected; set them Public before pointing `/main` at them.
- Staff codes 01–15 must match the ElevenLabs `update_state` tool (`ww01`..`ww15`) and the prompt.
