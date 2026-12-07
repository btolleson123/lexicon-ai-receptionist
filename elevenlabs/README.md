# ElevenLabs agent settings (not code, kept here for reference and rollback)

- Agent: "Lexicon AI Receptionist" `agent_9201m96gyc82ea1asd5j1p9sgh7w`, main branch `agtbrch_6701m96gydgffm7rrj9wwx9kw5xp`.
- `system_prompt.md` is the live prompt. First message is empty: Lexi speaks the opening from the prompt after a 1 s wait.
- LLM: claude-sonnet-4-6, reasoning off. Voice: Maxine (`lHOlSpUWEUk3iowyCAWP`). TTS eleven_v4_turbo with the
  pronunciation dictionary "Lexicon AI Receptionist pronunciations" (`R5CGo0seFbHsF7bP8lWp`, Tolleson -> "Tawleson").
- Keypad (DTMF) input on: 2 s timeout, # ends entry, keyed digits redacted from transcripts (partners can key in their PIN).
- Lexi's first words come from the `opening_line` variable that /init returns (greeting, partner opening, or returned-call line).
- Conversation-start webhook: `https://lexicon-reception-8618.twil.io/init`.
- Tools:
  - `save_message` (`tool_5001m96gypbseb6ar0jctqzcy7pr`): POST `/save` with for_person, caller_name, organization,
    callback_number, reason, urgency, call_type, plus `caller_id` = `system__caller_id` and `call_sid` = `system__call_sid`.
  - `check_partner_pin` (`tool_5401m9837vhhf48tafmejga3vtm1`): POST `/partner` with pin, `caller_id`, `call_sid`.
  - `update_state`: sets `staff_code` to ww01..ww15 before a transfer.
  - `transfer_to_number`: one rule to +1 470-712-3437 with post-dial digits `{{staff_code}}`.
  - `end_call`.
