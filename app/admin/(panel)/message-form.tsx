"use client";

import { useState } from "react";
import { sendMessageAction } from "../team-actions";

export interface FilledTemplate {
  id: string;
  name: string;
  subject: string;
  body: string;
}

/**
 * Writing to the customer from their record. A template fills the subject and the text, which can then be
 * changed; nothing is sent until "Send" is pressed. What is sent goes through the mail outbox and stays in
 * the record's timeline. `blocked` says why writing is not possible (no mail provider, data removed).
 */
export function MessageForm({
  entity,
  id,
  to,
  templates,
  warning,
  defaultSubject,
}: {
  entity: "order" | "lead";
  id: string;
  to: string;
  templates: FilledTemplate[];
  /** Shown above the form when a sent message would not leave the building. */
  warning?: string;
  defaultSubject: string;
}) {
  const [subject, setSubject] = useState(defaultSubject);
  const [body, setBody] = useState("");
  const [picked, setPicked] = useState("");
  const [sending, setSending] = useState(false);
  const leftover = /\{(name|ref|engine)\}/.test(`${subject}\n${body}`);

  /** The template text last put into the box: text that differs from it is the person's own work. */
  const [applied, setApplied] = useState("");
  /** A template chosen while the box holds the person's own text: offered, not forced. */
  const [offer, setOffer] = useState<FilledTemplate | null>(null);

  const fill = (t: FilledTemplate) => {
    setSubject(t.subject);
    setBody(t.body);
    setApplied(t.body);
    setOffer(null);
  };
  const pick = (templateId: string) => {
    setPicked(templateId);
    const t = templates.find((x) => x.id === templateId);
    if (!t) return setOffer(null);
    // A text already being written is never thrown away without being asked.
    if (body.trim() && body !== applied) setOffer(t);
    else fill(t);
  };

  return (
    <form action={sendMessageAction} className="grid gap-3" onSubmit={() => setSending(true)} data-testid="message-form">
      <input type="hidden" name="entity" value={entity} />
      <input type="hidden" name="id" value={id} />
      {warning && (
        <p className="notice notice--warn" role="note">
          <span style={{ gridColumn: "1 / -1" }}>{warning}</span>
        </p>
      )}
      <div className="field">
        <label htmlFor="msg-template">Start from a template</label>
        {templates.length === 0 ? (
          <p className="muted prose-sm" id="msg-template">
            No templates yet.{" "}
            <a className="link" href="/admin/templates">
              Write the texts you reuse
            </a>
            , and they appear here.
          </p>
        ) : (
          <select id="msg-template" className="select" value={picked} onChange={(e) => pick(e.target.value)}>
            <option value="">Write from scratch</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {offer && (
        <div className="notice notice--warn" role="group" aria-label="Replace your text?">
          <span style={{ gridColumn: "1 / -1" }}>
            Replace the text you have written with the template “{offer.name}”?
            <span className="flex flex-wrap gap-2" style={{ marginTop: 8 }}>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => fill(offer)}>
                Replace my text
              </button>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setOffer(null)}>
                Keep my text
              </button>
            </span>
          </span>
        </div>
      )}
      <div className="field">
        <label htmlFor="msg-subject">Subject</label>
        <input id="msg-subject" name="subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={160} required />
      </div>
      <div className="field">
        <label htmlFor="msg-body">Message to {to}</label>
        <textarea
          id="msg-body"
          name="body"
          className="textarea"
          rows={8}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={6000}
          required
          aria-describedby="msg-hint"
        />
        <p className="field__hint" id="msg-hint">
          Sent as written, from the shop&apos;s address, with the shop&apos;s name underneath. The customer&apos;s reply goes to the shop&apos;s contact address.
        </p>
      </div>
      {leftover && (
        <p className="field__error" role="alert">
          The text still holds a placeholder in braces (for example {"{name}"}). Replace it before sending.
        </p>
      )}
      <div>
        <button className="btn btn--sm" type="submit" aria-disabled={sending || leftover || undefined} onClick={(e) => (sending || leftover) && e.preventDefault()}>
          {sending ? "Sending" : "Send to the customer"}
        </button>
      </div>
    </form>
  );
}
