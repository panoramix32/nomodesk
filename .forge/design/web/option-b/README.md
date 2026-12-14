# Design option web-B — "Folio"
**Strategic hypothesis:** Lead with the wedge. An advisory-first register of files sorted by the Greek legal taxonomy, with every matter's last and next step visible, and the matter timeline as the centre of gravity. It should read as a lawyer's file system, not a project board or a court diary.

## Magic moment
- **Primary (client):** sign-in leads to the one-time "Το γραφείο σας είναι στημένο" screen, then the **Φάκελοι register**.
  - The register already shows, per client, every active matter with "Τελευταίο …" and "Επόμενο …" plus a "+ N αρχειοθετημένοι φάκελοι" line. Most of the magic is visible before any client is clicked.
  - Clicking a client opens the **file cover**: a one-sentence status ("2 ενεργοί φάκελοι, 2 αρχειοθετημένοι. Τελευταίο: … Επόμενο: …"), folder cards per active matter with the last note quoted, and an archive ledger.
- **Secondary (Σήμερα):** a "daily memo" grouped by matter (or by person). "+ χρόνος" opens presets or a from–to range (10:15–10:30).
- **Time-to-magic:** about 20 to 25 s (sign-in, one onboarding click, one click on the client). Target is under 60 s.

## Landing page (web): the sign-in screen
A split screen: dark ink panel with the message, sign-in form on paper.
- **Headline:** "Οι φάκελοι του γραφείου, ταξινομημένοι όπως τους σκέφτεστε."
- **Sub-headline:** "Ενοχικό, εμπράγματο, κληρονομικό, εταιρικό, δημόσιες συμβάσεις: οι κατηγορίες και τα πρότυπα διαδικασιών είναι ήδη εδώ. Κάθε φάκελος έχει το χρονολόγιό του και το επόμενο βήμα του."
- **Proof points (onboarding screen):** "13 νομικές κατηγορίες" · "9 πρότυπα διαδικασιών" · "18 φάκελοι σε 11 πελάτες" with history and next steps already in place.
- **Primary CTA:** "Είσοδος", then "Άνοιγμα φακέλων".
- **Screenshot order:** 01 sign-in, 02 ready, 03 register, 05 client cover, 06 matter timeline, 07 inline entry, 09 daily memo, 15 finance statement.

## Onboarding
1. Sign in: 2 fields and 1 click.
2. "Το γραφείο σας είναι στημένο" shows what is pre-loaded (categories, templates, files). It has no fields and says that nothing needs configuring. 1 click on "Άνοιγμα φακέλων". This screen is the zero-config claim made visible, and it appears once only.
3. The register shows last and next per matter. 1 click on a client opens the cover. **Total to magic: 3 clicks, 2 fields.**

Deferred: users, rates and category edits, all under "Ευρετήριο". Categories are presented as "ready, editable later", never as a setup step.

## Key screens
Prototype: `prototype/index.html` (clickable, no backend, "today" fixed to 14/12/2026).
| Screen | Purpose |
|---|---|
| Σύνδεση | Split screen with the positioning message |
| Το γραφείο είναι στημένο | One-time zero-config confirmation |
| Φάκελοι (first working screen) | Left index of the taxonomy grouped Αστικό / Εμπορικό / Εργατικό / Δημόσιο / Δικονομικό, with counts. Main area lists clients or categories (toggle), each matter line showing code, § category, title, last and next. A category select on mobile |
| Καρτέλα πελάτη | File cover with status sentence, folder cards (tab with code, § category and lead; body with title, last note quoted and next step with chain position), archive ledger, contact and Dropbox in the margin |
| Υπόθεση | Three columns: left margin (client, counterparty, people incl. external associates, billable time, Dropbox); centre **timeline spine** (date gutter, serif note, author, time, files) with the inline composer on top; right **Επόμενα βήματα** (procedure template steps done / current / to come, "Πώς:" how-to note, standalone steps) |
| Νέα εγγραφή | Inline composer: paragraph or one line, date, from–to, type, billable, file or Dropbox link, next step (owner, due). Ctrl/⌘+Enter saves. The global "Νέα εγγραφή" first asks "Σε ποιον φάκελο;" with matters grouped by category |
| Σήμερα | Daily memo: overdue and today by matter or person; "Καταγράφηκαν σήμερα"; next days |
| Ημερολόγιο | Month: compact grid with dots (deadline vs step) and the selected day's agenda beside it. Week: one row per day |
| Οικονομικά | Statement in prose ("Τον Δεκέμβριο καταγράφηκαν 69,75 ώ …"), ledger of billable time by client and month with recorded invoice numbers, recorded-invoice ledger, receipts per month with bar rules. "Καταγραφή τιμολογίου" opens an inline form |
| Ευρετήριο | Categories by group with counts, templates with steps, users, rates, external associates, iCal URL |

## Design system
`tokens.json` holds colour (light, plus dark specified), contrast, type, spacing, radius, shadow and motion.
- **Visual language:** warm paper (#FAF8F3), ink (#1D1B18), a single oxblood accent (#8A2432) for links, the § mark and overdue items, and sage for "paid".
  - Serif (Georgia on Mac) for client names, titles and every note lawyers read. Sans for metadata and controls.
  - Hairline rules and ledgers instead of cards and pills. No kanban, no progress bars, no coloured status pills.
- **Components:** top nav with underline state, taxonomy index, register line, file cover, folder card, timeline entry with date gutter, inline composer, procedure step list, ledger table with totals rule, memo action line, mini-month with dots.
- **Accessibility:**
  - All text pairs pass AA, lowest 6.10:1. Ink on paper is 16.19:1 and oxblood on paper 8.32:1.
  - Input borders use #8F8472 (3.68:1).
  - Links are underlined. Deadlines carry the word "Προθεσμία" and overdue items carry "εκπρόθεσμο από …", so colour is never the only cue. Reading text is 16.5 px serif with 1.55 line-height.
  - Known gap: the mini-month grid needs arrow-key navigation in the build.

## Scorecard (1–5)
| Criterion | Score | Why |
|---|---|---|
| Clarity of value | 4 | The register shows the value ("last and next for every file") with no clicks. The memo-style Σήμερα is less prominent than in C. |
| Time-to-magic | 4 | 3 clicks, about 20 to 25 s. Partial magic appears on the first working screen. |
| Differentiation | 5 | The taxonomy, procedure steps and timeline-centred file are visible everywhere. Nothing resembles ClickUp or a court diary. |
| Build cost (inverse) | 3 | The three-column matter page, inline composer, template-driven steps and careful serif/Greek typography cost more than A. The template content has to be written and checked by a lawyer. |
| Accessibility | 4 | Highest contrast of the three, underlined links, large reading text. The dense two-column register lines need testing at 200% zoom. |
| Brand fit | 5 | "Calm, precise, for people who read contracts all day" is the brief, nearly word for word. |
| Risk (inverse) | 3 | Less familiar than A, and the paper/serif look may read as old-fashioned to some. The moat depends on template content we have to write. |
| **Total** | **28 / 35** | |

## Trade-offs
- Σήμερα is the second tab, not home. If Maria's real daily habit is the to-do list, B makes her take one extra click every morning.
- Logging is fast inside a matter but slower from scratch (pick the matter, then write) than C's one-liner.
- Will not appeal to litigation-heavy offices (deadline-first users) or to users who want a modern, app-like look.
