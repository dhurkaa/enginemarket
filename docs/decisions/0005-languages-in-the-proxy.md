# 5. Languages are a prefix handled in the proxy, not a route folder

**Status:** in force.

## Situation

The site existed in English, with addresses already linked and indexed (`/engines`, `/contact`), when
Slovak, Czech and German were added. The usual way to add languages in the App Router is a `[locale]` folder
around every route, which would have moved every file and changed every English address.

## Decision

- English keeps its addresses, without a prefix. The other languages live under `/sk`, `/cs` and `/de`.
- `proxy.ts` recognises the prefix, rewrites the request to the route without it and passes the language on
  in a request header. Server code reads it from there (`i18n/server.ts`); `next-intl` supplies the texts
  from `messages/<locale>.json`.
- Every internal link is written through `lp()` / the link helpers in `i18n/link.ts`, which add the prefix of
  the current language.
- `npm run messages:check` fails when a language is missing a text that English has, or the other way round.

## What it costs

- A link written as a bare string (`href="/engines"`) silently leads a Slovak visitor to the English page.
  Review for it; the browser tests walk the main journeys in every language.
- Legal texts and the engine reference data are English only. The pages say so in the visitor's language
  rather than showing a translation nobody qualified has checked.
- The Slovak, Czech and German texts were written by the developer, not by native speakers. Having them
  read is on the launch checklist.
