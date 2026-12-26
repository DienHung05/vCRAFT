# ADR-0030: Listed pieces are bought from a cart, without an account

**Status:** Accepted
**Date:** 2026-12-26
**Deciders:** Maintainer

## Context

Every product page ended in "Gửi yêu cầu báo giá". That fits a hotel ordering five hundred cups, not a visitor who
wants the one bowl on the screen, whose price and stock are already shown. The quotation flow (request, sealed
offers, acceptance, allocations) needs an account and days of waiting, and its `order` is one accepted quotation,
so a cart of pieces from several households does not fit into it.

## Decision

- A piece that is published, priced and in stock is bought with **Mua** or put in a **cart**. The quotation
  request stays for more than 20 of one piece, for custom work, and for pieces without a price.
- The cart lives in the browser and holds only product ids and quantities. Prices and stock are read from the
  server each time, and the order is refused (`RETAIL_PRICE_CHANGED`) when the price the buyer saw is no longer
  the price.
- The checkout has four steps: delivery details, payment method, confirmation, receipt. One checkout is one
  `retail_order`, split into one `retail_parcel` per household, because each household packs and ships its own
  pieces. These are **new tables**; quotation orders and their payments are not touched.
- **No account is needed.** The browser makes a random 256-bit secret for each order and the database stores only
  its SHA-256. The secret opens the receipt (as a private link, in the URL fragment, which is never sent to a
  server), and a repeated request with the same secret answers the existing order instead of placing a second
  one. The phone number of the order opens it too, under a rate limit; a wrong guess and an unknown code get the
  same answer.
- Stock is taken when the order is placed. An unpaid online order holds it for 30 minutes per attempt, then
  expires and gives it back; this runs inside the API, so it does not depend on the worker. To keep a
  prankster from holding the stock, one phone number may have five orders that no household has accepted yet.
- Cash on delivery and the online methods of ADR-0021 are offered; demo mode (ADR-0025) applies here as well,
  with normal payment wording throughout. The foot of a demo receipt only says that it is not a proof of payment.
- A shipping fee is not part of the total: the household calls the buyer to agree on it before sending.
- Money that arrives for a cancelled parcel, or twice, is recorded as **owed back**; the village board returns it
  outside the system and records that in Admin → Đơn mua lẻ.

## Options considered

- **A. Turn a purchase into a quotation request that is accepted at once.** Rejected: it needs an account, one
  household per order and invented quotations, and would mix sales into the coordination queue.
- **B. Reuse the `payment` table with a nullable order.** Rejected: its foreign key, deposit and balance rules
  belong to quotation orders; every query would need a new condition.
- **C. A cart stored on the server.** Rejected for now: it needs a guest identity and clean-up, and only adds the
  same cart on two devices.
- **D. New tables for retail orders, sharing the payment gateways.** Chosen.

## Consequences

- The privacy policy names retail delivery details, so its version changed to `2026-12-26`; people are asked for
  consent again the next time it is needed. The details are removed when the account is deleted, and after 24
  months in any case; the sale itself is kept.
- An account with a parcel on its way cannot be deleted, neither the buyer's nor the household's.
- The receipt e-mail goes through the outbox, so it is sent only where the worker runs. The receipt page is
  complete without it.
- Web and API must be deployed together, after the migration: the older web build does not know the new
  notification types.
