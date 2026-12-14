# DEFINE — Nomodesk (working name)  ·  Gate G1
> Draft 2, 14 Dec 2026, after interview round 1. Built from the Plaud transcript of the meeting with Maria. ✅ confirmed by user · 🟡 assumption (user may veto) · ❓ open.

| Field | Content | Status |
|---|---|---|
| **Customer** | Primary user: Maria, partner in a small Greek law practice that is mostly advisory (courts are about 30% of the work). Two cooperating offices with separate staff, plus external associates. Roughly 5 to 10 users, all on Mac. Payer: the practice. v1 is built for this one practice only (user decision). A product for other Greek law firms is a later option, not a v1 design goal. | ✅ |
| **Pain** | Matter knowledge lives in shared Apple Notes, a shared calendar and Dropbox. To know where a client stands she opens each client one by one. Procedural history (who did what, when, what the registry said) is scattered in day-by-day notes covering about 30 matters at once. Time spent is not captured, so billable work leaks. She tried ClickUp and 6 to 8 other tools and dropped them because configuration took too long; legal tools she saw are court-centric. | ✅ |
| **Outcome** | From "open every client to find out what is pending" to "one screen shows today's actions across all matters, and one click on a client shows every file, its history and what is next". Target: status of any matter in under 30 seconds; daily plan visible without opening a single client card. | 🟡 |
| **Mechanism** | (1) A matter timeline where every interaction is an event with date, author, free note, time spent and attached documents or links. (2) Next actions with owner and due date that roll up into a daily and calendar view. (3) Legal categories and procedure templates that come pre-filled, so nobody configures anything. | 🟡 |
| **Pricing** | No price agreed. Meeting outcome: demo first, cooperation model afterwards. Working assumption: infoteam HELLAS funds the demo; after it, either a fixed-price custom build plus monthly support and hosting, or a product route with per-seat subscription. No payment rail in v1. | 🟡 |
| **Proof** | One design partner (Maria) who actively asked for it and offered feedback time. Her own evidence: Cyprus firms use integrated legal tools (CRM, KYC, tax-office procedures); one took about 18 months to onboard 1,500 companies. Market size, competitors and willingness to pay in Greece: pending research. | ❓ |
| **Magic moment** | Click a client and see all files (active and archived), the last thing that happened and the next thing due, on one screen. Second moment: the "Today" view listing every action due across all matters. Time-to-magic target: under 60 seconds from first login on seeded data. | 🟡 |
| **Differentiation** | Pending research. Hypothesis: advisory-first rather than court-first, Greek legal taxonomy pre-loaded, zero-configuration start. | ❓ |

## Scope v1
- **Platforms:** web only, responsive (desktop Mac browsers first, usable on a phone). No native app. | ✅
- **Tenancy:** single practice, no multi-tenancy in v1. Ruling recorded: tenant isolation is a retrofit if this becomes a product. | ✅
- **Deliverable:** working application with login and database, seeded with realistic fictional Greek data, for hands-on feedback from Maria. Not yet cleared for real client data. | ✅
- **Must-have (v1):**
  1. Clients and matters: client card with active and archived matters, pre-loaded legal categories (ενοχικό, εμπράγματο, κληρονομικό, δημόσιες συμβάσεις, εταιρικό and more).
  2. Matter timeline: events with date, author (internal or external associate), free-text note, attachments or links.
  3. Actions: next steps with owner and due date; standalone or chained as a workflow; optional "how to do it" note.
  4. Calendar and "Today" view across all matters; views by client, day, month, action.
  5. Time entries on events (for example 10:15 to 10:30 call), billable flag and category, flexible rate.
  6. Financial overview: billable totals, receipts per month, invoices per client (recorded, not issued).
- **Explicit non-goals (v1):** AI features (natural-language questions, AI data entry, suggested workflows); meeting recording and transcription; issuing invoices or myDATA/AADE integration; court-diary tooling; KYC; client portal.
- **Roles & permissions:** everyone in the practice sees everything (Maria's stated preference). One admin role for users and settings. External associates recorded as people, without login. | 🟡
- **Integrations:** Dropbox as link-out per client and per event in v1 (paste a Dropbox link or path); real Dropbox API sync later. Calendar: in-app calendar first, with an iCal feed she can subscribe to from Mac Calendar. Email linking: store a reference or pasted link, no mailbox integration. | 🟡
- **Content & data:** client identity data, matter notes that can contain privileged and special-category information, uploaded documents. Small volumes (tens of clients, hundreds of matters). Seeded with realistic fictional Greek data for the demo.

## Constraints
- **Compliance:** GDPR with lawyer–client privilege on top. EU-only hosting. Encryption at rest and in transit, audit log of access, export and deletion per client. On-premise option was raised and left open. Accessibility target WCAG 2.2 AA.
- **Languages / locales:** Greek UI first, i18n-ready for English. Europe/Athens, EUR. | 🟡
- **Branding assets supplied:** none yet.
- **Budget / deadline / hosting:** demo wanted quickly; EU VPS (Docker); new private GitHub repo `panoramix32/nomodesk`. | 🟡
- **Name:** Nomodesk as working name; trademark and domain check pending in research. | 🟡

## Success metrics (first 90 days)
- Maria and at least two colleagues log events on 4 of 5 working days.
- At least 80% of active matters have a next action with owner and due date.
- Time-to-status for a random matter under 30 seconds in a test with Maria.
- At least 10 concrete feedback points from the demo session, and a go or no-go on the cooperation model.

## Assumptions the user has not vetoed
| # | Assumption | Impact if wrong |
|---|---|---|
| A1 | Payer is the practice; Maria decides | Changes pricing and sales motion |
| A2 | Everyone sees everything; one admin | Role model and tenant isolation tests grow |
| A3 | Dropbox as links in v1, no API sync | Adds OAuth, sync jobs and a Dropbox app review |
| A4 | Invoices are recorded, not issued | Issuing brings myDATA and accounting rules into scope |
| A5 | Greek UI first | English-first changes copy and the seed data |
| A6 | AI is phase 2 | Phase 1 architecture must still keep data structured for it |
| A7 | EU VPS hosting is acceptable for the demo | On-premise changes deployment and support cost |
| A8 | infoteam HELLAS funds the demo; commercial model agreed after it | Unpaid build with no agreed owner of the IP or the running cost |
| A9 | Only fictional data until security hardening and a DPA are in place | Real privileged data in a demo environment is a GDPR and professional-secrecy exposure |
| A10 | New private repo `panoramix32/nomodesk` | Repo name follows the final product name |

## Open questions blocking G1
1. Research verdict on the name Nomodesk and on competitors (running).
