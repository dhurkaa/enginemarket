# Decision records

The choices that shape EngineMarket, each on one page: what the situation was, what was decided, what it
costs. They are written so that the next developer can tell a deliberate choice from an accident before
changing it. A record is not a rule for ever: when one stops being true, write a new record that replaces it
and say so in the old one.

| # | Decision | Status |
|---|---|---|
| [1](0001-one-application.md) | One Next.js application: no separate API, queue or worker | In force |
| [2](0002-sql-without-an-orm.md) | Plain SQL on PostgreSQL, with an embedded database for development and tests | In force |
| [3](0003-stock-is-a-primary-key.md) | A held unit is a row whose primary key is the engine | In force |
| [4](0004-nonce-csp-and-data-cache.md) | A strict, per-request Content Security Policy; cache the data, not the pages | In force |
| [5](0005-languages-in-the-proxy.md) | Languages are a prefix handled in the proxy, not a route folder | In force |
| [6](0006-mail-outbox.md) | Every mail goes through an outbox; the text is the mail | In force |
| [7](0007-demo-mode.md) | Demo mode is sealed off in three independent ways | In force |
| [8](0008-order-link-not-accounts.md) | Buyers have no accounts: a private link, exchanged for a cookie | In force |
| [9](0009-documents.md) | Order documents from an own PDF writer; an invoice is stored as issued | In force |
| [10](0010-payments-behind-an-interface.md) | Payments behind one interface, a sandbox for tests, live cards behind a second switch | In force |
| [11](0011-nothing-unverified-as-fact.md) | Every public fact carries a verification state | In force |

Not built, on the owner's decision: the trade portal (phase 6 of [the upgrade brief](../UPGRADE.md)).
