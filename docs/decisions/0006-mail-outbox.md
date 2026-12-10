# 6. Every mail goes through an outbox; the text is the mail

**Status:** in force.

## Situation

A mail is how a buyer learns their order was confirmed, where to pay and that the engine has shipped. Two
things used to be possible: a status changed and the mail was never sent (the provider was down at that
moment), or a mail was sent for a change that was then rolled back.

## Decision

- A mail is first a row in `mail_outbox`, written **in the same transaction** as the change it reports.
  Either both exist or neither does.
- Delivery happens after the commit, and again from the scheduled `mail` job, up to six attempts with
  growing waits. The final outcome is written into the order's history or the enquiry's timeline, so staff
  see "delivered", "failed" or "not sent: no mail provider is configured" next to the event.
- **The plain text is the mail.** It is what is stored, what staff see and what is tested. The HTML part is
  built from that text at the moment of delivery (`lib/mail-html.ts`) and adds no content.
- Texts are per language in `content/mails.ts`; a buyer is written to in the language they ordered in.
- Without a provider, nothing is sent and the admin says so. Nothing pretends.

## What it costs

- A mail can arrive seconds to minutes after the change, and, when a provider answers slowly and the retry
  overlaps, conceivably twice. Never zero times without the admin showing it.
- Mail texts hold personal data, so they are deleted by the retention job 90 days after they were handled
  and blanked when a customer's data is erased.
- Mails have not been read in real mail programs (Outlook, Gmail, Apple Mail) or sent to a real mailbox;
  that is on the launch checklist.
