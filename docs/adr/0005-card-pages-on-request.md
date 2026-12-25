# Read card pages of procash.app one at a time, on request

procash.app lists cashback categories and MCC codes of bank cards. The Bonuses rules can be compared with one of its card pages. The owner opens the comparison, picks the changes and applies them; nothing changes by itself.

Browsers may not read that site from another address, so the [sign-in service](../../server/cardPage.ts) opens the page. It serves only a signed-in owner, only `/bank/<bank>/<card>` addresses of that site and at most 20 pages an hour. It sends nothing about the owner and keeps no copy. The terms of procash.app forbid mass extraction of its database, so there is no crawl, schedule or bundled copy, and a refusal by the site is not worked around.

The [app reads the page](../../src/4-features/bonuses/cardPage.ts) as an inert document. Unreadable codes fail the whole page, because a half-read one would offer to delete good codes. Only MCC codes are compared. Rates and limits there are prose and can be out of date, so they are shown for reference.

Selected changes [start with the open month](../../src/4-features/bonuses/cardRules.ts). A category or list of exceptions that earlier months rely on is closed and goes on as a new one. Categories missing from the page, places, rates and limits stay.
