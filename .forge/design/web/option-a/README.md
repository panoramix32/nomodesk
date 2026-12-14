# Design option web-A — "Cornerstone"
**Strategic hypothesis:** Use the proven practice-management layout (left navigation, dashboard, matters list, matter detail with tabs) so nothing on first contact looks broken or unfamiliar. This has the lowest adoption risk and the weakest differentiation.

## Magic moment
- **Primary (client):** sign-in leads to the dashboard. The welcome card's first link, "Ανοίξτε την καρτέλα πελάτη «ΒΟΡΤΥΠ»", opens the client page. That page shows two summary tiles (last event, next action) above stacked tables of **active (2)** and **archived (2)** matters. Each row shows the last event and the next action with a due tag.
- **Secondary (Σήμερα):** the dashboard already lists today's and overdue actions across all matters. "Χρόνος" opens presets (15′/30′/45′/1 ώ/1 ώ 30′) with a billable checkbox.
- **Time-to-magic:** about 15 to 20 s on seeded data (1 click to sign in, then 1 click to reach the client). Target is under 60 s.

## Landing page (web): the sign-in screen
No public landing page (single-practice tool). The sign-in screen and the dashboard carry the message.
- **Headline:** "Σύνδεση". Office name above the card: "Θεοδωρίδου & Συνεργάτες".
- **Sub-headline:** "Συνδεθείτε με τον λογαριασμό του γραφείου."
- **Proof points (dashboard welcome card):** "Το γραφείο σας είναι έτοιμο". Clients, matters, legal categories and procedure templates are already loaded. It then lists three first steps.
- **Primary CTA:** "Σύνδεση".
- **Trust line:** "Φιλοξενία σε διακομιστή στην ΕΕ · κρυπτογραφημένη σύνδεση".
- **Screenshot order:** 01 sign-in, 02 dashboard, 05 client card, 07 matter overview, 03 Σήμερα, 10 new entry, 13 calendar, 15 finance.

## Onboarding
1. Sign in: 2 fields (pre-filled in the demo) and 1 click.
2. Dashboard with a dismissible 3-step welcome checklist. The steps tick themselves off as the user visits a client, opens Σήμερα and logs time.
3. Click step 1 to open the client card. **Total to magic: 2 clicks, 2 fields.** Today's actions are already on the dashboard, and logging time takes 2 more clicks ("Χρόνος", then a preset).

Deferred: user invites, rates, categories and the iCal feed. All live in Ρυθμίσεις and none are needed to start.

## Key screens
Prototype: `prototype/index.html` (clickable, no backend, in-memory state, "today" fixed to Monday 14/12/2026).
| Screen | Purpose |
|---|---|
| Σύνδεση | Email and password, password reset link |
| Πίνακας ελέγχου (first screen) | Greeting, welcome checklist, 4 KPI tiles, today and overdue actions, recent activity, upcoming deadlines |
| Σήμερα | Overdue and today, grouped by owner or by matter; next 7 days; one-click time presets per action |
| Πελάτες | Searchable table: active/total matters, last event, next action |
| Καρτέλα πελάτη | Last event and next action tiles, active and archived matter tables, contact details, Dropbox link |
| Υποθέσεις | Matters table with Active / Archived / All filter |
| Υπόθεση | Tabs: Επισκόπηση (recent timeline and next actions), Χρονολόγιο, Ενέργειες (chains with step x of y, plus standalone), Πρόσωπα (internal and external, no login), Χρόνος (time entries) |
| Νέα καταχώριση | Modal form: matter, type, date, from–to, billable, note, file or Dropbox link, optional next action (owner, due date). Saving opens the matter timeline |
| Ημερολόγιο | Month grid and 7-column week; deadlines in red, labelled "Προθεσμία" (not colour alone); agenda list on mobile |
| Οικονομικά | KPI tiles; billable hours and value by client for Oct, Nov and Dec; receipts bar chart; recorded invoices table; "Καταγραφή τιμολογίου" modal (external number only, nothing is issued) |
| Ρυθμίσεις | Users (one admin, everyone sees everything), 13 legal categories, 9 procedure templates, rates, iCal URL |

Mobile (390 px): the top bar has a hamburger drawer, tables drop secondary columns and modals go full-screen.

## Design system
`tokens.json` holds colour (light, plus dark specified but not built), contrast results, type, spacing, radius, shadow/elevation and motion.
- **Visual language:** navy sidebar (#13253B), white cards on cool grey (#F4F6F9), one blue accent (#1D5BA8), pill tags, 8 to 12 px radii, system sans (SF Pro on Mac).
- **Components:** sidebar nav with count badge, top search with typeahead, KPI tile, card with header, data table (clickable rows), tabs, segmented control, action row (checkbox, title, matter link, owner avatar, due tag, time presets), vertical timeline, file and Dropbox chips, modal form, toast.
- **Accessibility:**
  - Every text pair passes AA. The lowest is billable tag text on its tint at 5.14:1. Links and primary buttons are 6.74:1.
  - Input borders were darkened to #7D8999 to clear the 3:1 non-text minimum.
  - There is a skip link, a visible 3 px focus ring and role="checkbox" with aria-checked on action checkboxes. Targets are at least 28 px.
  - No CSS uppercase, so Greek capitals keep correct tonos handling.
  - Known gap: the tabs lack arrow-key roving focus. Add it in the build.

## Scorecard (1–5)
| Criterion | Score | Why |
|---|---|---|
| Clarity of value | 4 | Everyone recognises the layout. The dashboard spreads attention across KPIs, so the client-card magic is one click away rather than on screen. |
| Time-to-magic | 4 | 2 clicks, about 15 to 20 s. |
| Differentiation | 2 | Reads as Clio or PracticePanther in Greek. The taxonomy only shows as tags and in Settings. |
| Build cost (inverse) | 4 | Standard CRUD screens and tabs, nothing novel. |
| Accessibility | 4 | Well-trodden patterns with checked contrast. Tab keyboard handling is still to do. |
| Brand fit | 3 | Calm and precise, but generic SaaS. Nothing says "made for people who read contracts". |
| Risk (inverse) | 4 | Lowest adoption risk. The residual risk is that Maria files it with the ClickUp-style tools she dropped. |
| **Total** | **25 / 35** | |

## Trade-offs
- Sacrifices the wedge. Advisory-first and zero-config are only implied by seeded data, and nothing on screen argues that this is different.
- The dashboard is a screen to maintain (KPIs, widgets), and it tempts scope creep towards reporting.
- Will not appeal to a buyer looking for "the Greek tool built for us", or to power users who want to log without forms. The modal form plus tabs take the most clicks per logged event of the three options.
