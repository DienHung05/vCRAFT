# ADR-0029: Every open quotation request is visible to all approved households

**Status:** Accepted, supersedes the eligibility rule and the coordination condition of [ADR-0026](0026-open-coordinated-requests.md)
**Date:** 2026-12-24
**Deciders:** Maintainer

## Context

ADR-0026 opened only coordinated requests that an administrator had claimed, and only to households that work in
the request's category. In practice "Yêu cầu đang mở" was almost always empty: a household could not see what
buyers were asking for, could not choose work outside its declared categories, and the page was hard to demonstrate.

## Decision

- A request is **open** from the moment it is sent until its bidding deadline, coordinated or not, claimed or not,
  with or without a category.
- Every `APPROVED` household whose representative is not locked sees all open requests except its own, up to 200,
  nearest deadline first.
- A request that **fits** the household (BR-05: it works in the category and has free capacity) carries a
  "Đề xuất" / "Recommended" badge and is listed first. The badge is a hint; it does not limit who may offer.
- The list still shows only a **redacted summary**: category, quantity, unit, bidding deadline and required-by
  date. Buyer identity, title, design, budget, destination and attachments stay hidden.
- A household responds without an invitation: a contribution offer on a coordinated request, a direct quotation
  on any other. Doing so adds it to the invitation list, which opens the full request to it as to any invited
  household. Sealed offers (FR-RFQ-06), editing and withdrawing work unchanged.
- BR-05 is unchanged: it still decides who is invited and notified automatically.

## Options considered

- **A. Keep the filter and widen the categories.** Rejected: households still could not see what they are missing.
- **B. Show everything, but allow offers only on fitting requests.** Rejected: the household knows its craft better
  than its declared capacity does, and the buyer or the administration still chooses among the offers.
- **C. Show everything, mark what fits, let the household choose.** Chosen.

## Consequences

- A buyer who picks specific households can also receive quotations from others. The request form says so.
- Any approved household can read a full request by sending an offer on it. The privacy policy now states this,
  so its version changed to `2026-12-24` and people are asked for consent again the next time it is needed.
- `GET /me/open-requests` replaces `GET /me/open-coordinated-requests`.
- A declared capacity still limits the offered quantity. A household that declared none in the category is not limited.
