# Design brief — Nomodesk · web

## Customer
Maria, partner in a small Greek law practice that is about 70% advisory and 30% court work. Two cooperating offices, 5 to 10 users, all on Mac, plus external associates who do not log in. She has tried and dropped ClickUp and 6 to 8 other tools because setting them up took too long. Lawyers reject a tool on first contact if something looks broken or asks them to configure it.

## Magic moment
1. Click a client and see, on one screen, every matter (active and archived), the last thing that happened and the next thing due.
2. The "Σήμερα" (Today) view: every action due across all matters, with one-click time entry.
Time-to-magic target: under 60 seconds from first login, on seeded data.

## Differentiation wedge
Advisory-first, zero-configuration, Greek. The legal taxonomy and procedure templates are already there. Nothing on screen should look like a generic project-management tool or like a court diary.

## Key screens (v1)
1. Sign-in.
2. Σήμερα: actions due today and overdue, across matters, grouped by owner or matter; quick "log what I did" entry.
3. Πελάτες: client list with search; client card with active and archived matters.
4. Υπόθεση: matter page with timeline of events (date, author, free note, time spent, attachments or links), next actions (standalone or chained as steps), people involved (internal and external).
5. New event / new action entry: fast, keyboard-friendly, accepts a paragraph or a telegraphic line; attach a file or paste a Dropbox link; optional time range (for example 10:15 to 10:30) and billable flag.
6. Ημερολόγιο: month and week, showing deadlines and actions.
7. Οικονομικά: billable time by client and month, receipts per month, recorded invoices per client.
8. Ρυθμίσεις: users, legal categories (pre-loaded: ενοχικό, εμπράγματο, κληρονομικό, δημόσιες συμβάσεις, εταιρικό, εργατικό, διοικητικό and more), rates.
No public landing page is needed for a single-practice tool; the "landing" is the sign-in screen and the first screen after login.

## Content rules
- Greek UI. All sample data fictional and realistic for a Greek law office: clients, matters, registry visits, served pleadings, opinions, extrajudicial notices. Use the terms lawyers use: φάκελος, υπόθεση, ενέργεια, προθεσμία, δικόγραφο, γνωμοδότηση, εξώδικο.
- Invoices are "καταγεγραμμένο τιμολόγιο" with an external reference number. The tool does not issue invoices.
- Dropbox appears only as links.
- No AI features, no recording, no court-diary module, no KYC, no client portal.

## Brand inputs
None supplied. Working name Nomodesk, internal only. Tone: calm, precise, professional; a tool for people who read contracts all day. Dense information is fine if it is legible. No stock-photo or generic "AI" imagery.

## Constraints
- Responsive: desktop first (1280 and up, Mac Safari and Chrome), usable at 390px for looking things up and logging an event on the move.
- Accessibility: WCAG 2.2 AA. Greek typography must render properly (polytonic not required; check accents and capitals with tonos).
- Locale: el-GR, Europe/Athens, EUR, dates as dd/mm/yyyy, 24-hour time.
- Everyone in the practice sees everything; one admin role.
- Light and dark themes are optional; light must be excellent.
