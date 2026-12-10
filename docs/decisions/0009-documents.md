# 9. Order documents from an own PDF writer; an invoice is stored as issued

**Status:** in force.

## Situation

A buyer needs an order confirmation and, once paid, an invoice, in their language, with Slovak, Czech and
German characters. The upgrade brief allows a new dependency only when it removes real risk; PDF libraries
are large, and the documents needed here are one layout of text, lines and a table.

## Decision

- **A small PDF writer of our own** (`lib/pdf/doc.ts`, `lib/pdf/font.ts`): A4 pages of text, lines and
  rectangles in one embedded TrueType font, with the mapping that lets text be selected, searched and read
  aloud. No PDF dependency.
- **The invoice is data first.** When an order is paid, the whole invoice (seller, buyer, lines, totals) is
  stored in `invoices.data`. The PDF is produced from that record every time. Changing the company's address
  or an order afterwards cannot alter an invoice that already exists.
- **Numbers have no gaps.** `<year>-0001` onwards; the year's counter row is locked while a number is taken,
  in the same transaction that stores the invoice, so a failure does not use a number up.
- **No documents without the seller's identity.** Until the legal name, address and VAT ID are entered in
  the settings, neither document exists and the pages say so.

## What it costs

- The writer does little: one font weight (bold is drawn with an outline), no images, no forms.
- **No credit notes.** A refund needs one and the shop does not produce it; the accountant has to. Reverse
  charge and a separate billing address are not built either.
- Not verified: no accountant has read an invoice, the files have not been opened in Adobe Reader or
  printed, and the numbering under real concurrency has run only on the embedded database
  ([decision 2](0002-sql-without-an-orm.md)).
