# Design option web-Selected — "Folio (B + C)"
**Strategic hypothesis:** Keep B's case-file product, which is advisory-first and organised by the Greek taxonomy, and remove its one weakness by making C's Σήμερα the home screen. Then make the zero-configuration promise concrete where it matters most: when a new matter opens, the category's procedure template is already laid out as editable steps.

Status: composed for confirmation. Nothing here is locked until the user approves this prototype.

## What comes from where
**From B (Folio), unchanged in substance**
- The visual language and tokens: paper, ink and oxblood; serif for what lawyers read, sans for metadata; hairline rules and ledgers; no pills, no kanban.
- The top navigation with an underline state, and the sticky header.
- Sign-in copy and layout (S-WEB-1), and the one-time "Το γραφείο σας είναι στημένο" screen (S-WEB-2).
- The Φάκελοι register (S-WEB-6): the taxonomy index with counts, grouping by client or by category, last and next step per matter, the "+ N αρχειοθετημένοι" line, and a category select on mobile.
- The client card (S-WEB-7): file cover with a status sentence, folder cards that quote the last note, the archive ledger, and contact and Dropbox details in the margin.
- The three-column matter page (S-WEB-8): people, counterparty, time and Dropbox on the left; the timeline spine in the middle; chained next steps with "Πώς:" notes on the right.
- The plain-language inline composer ("Τι έγινε στον φάκελο;"): paragraph or one line, date, from–to, type, billable, file or Dropbox link, next step with owner and date, and Ctrl/⌘+Enter to save.
- The global "Νέα εγγραφή" page that asks "Σε ποιον φάκελο;" (S-WEB-9).
- Ημερολόγιο month and week (S-WEB-13, 14), Οικονομικά with the recorded-invoice form (S-WEB-15), and Ευρετήριο with categories, templates, users and rates (S-WEB-16).
- Seed data, words, date and number formats.

**From C (Telegraph), redrawn in B's language**
1. Σήμερα is the first screen after sign-in (S-WEB-3). It keeps C's structure: Εκπρόθεσμα, Σήμερα and Επόμενες 4 ημέρες; scope set to "Όλο το γραφείο" or "Μόνο εμένα"; grouping by owner, by matter or as a flat list; +15′ and +30′ one-click time on every step; and the "Καταγράφηκαν σήμερα" side panel with my total and the office total. Section heads are serif with ink rules, overdue items are in oxblood with the words "εκπρόθεσμο από …", and the freshly logged row is highlighted in ochre. C's green, graphite, monospace and red and amber chips are not used.
2. `/` (and ⌘/Ctrl+K) opens a lookup palette from any screen (S-WEB-5). It searches clients and matters; C's version searched clients only. Each result shows active and archived counts or the matter code, and the next step. When nothing matches, it offers "Νέος πελάτης «…»" and "Νέος φάκελος". The header search field became a button that opens the same palette.
3. The navigation order is now Σήμερα, Φάκελοι, Ημερολόγιο, Οικονομικά, Ευρετήριο, and the Nomodesk mark links to Σήμερα.

**Not adopted from C:** the shorthand capture syntax (`#client`, `>>`, `@owner`), its live parse preview and its hint row. On Σήμερα, logging uses B's composer behind a matter picker (S-WEB-4). C's client side sheet, Πελάτες table, per-person week swimlanes and settings-first "Συντομεύσεις" tab were also dropped; B's equivalents stay.

**New (no option drew these)**
- **Νέος πελάτης** (S-WEB-10). Only the name is required. Type defaults to "Φυσικό πρόσωπο". Phone, email, city, ΑΦΜ (checked for 9 digits), contact and Dropbox path (suggested from the name) are optional. A possible-duplicate hint appears while typing ("Υπάρχει ήδη: Κωνσταντίνος Ραφαηλίδης…"). The primary action is "Αποθήκευση και νέος φάκελος".
- **Νέος φάκελος** (S-WEB-11). Step 1 is the pre-loaded taxonomy as a radio index grouped Αστικό, Εμπορικό, Εργατικό, Δημόσιο, Δικονομικό, with the number of templates next to each category. Step 2 is the category's templates (the first is preselected) or "Χωρίς πρότυπο". Step 3 is the title (prefilled with "‹template› — "), owner and counterparty. A sticky preview, "Θα ανοίξει ως", shows the next code (Φ-2026/067), the § category and every step with its proposed owner, working-day date and "Πώς" note.
- **Matter opened from a template** (S-WEB-12). The matter opens with the steps already in the right-hand column, in edit mode, under a notice. The user can edit text, owner and date, move a step up or down, remove it (with an undo), or add a step. "Επεξεργασία" is now available on every chain, including seeded ones.
- **Worked example.** New client Ελπίδα Νικολαΐδου (Καλαμαριά), § Κληρονομικό, "Αποδοχή κληρονομιάς μητρός — διαμέρισμα Νέας Κρήνης". Six steps:
  - Πιστοποιητικά θανάτου και πλησιεστέρων συγγενών (ΘΛ, 17/12)
  - Πιστοποιητικό μη δημοσίευσης διαθήκης (ΘΛ, 21/12)
  - **Προθεσμία** Δήλωση φόρου κληρονομιάς myPROPERTY (ΝΠ, 04/01/2027)
  - Ενημέρωση πελάτη (ΜΘ)
  - Πράξη αποδοχής στον συμβολαιογράφο (ΜΘ)
  - Καταχώριση στο Κτηματολόγιο (ΘΛ)
  
  The edit then adds "Αντίγραφο Ε9 και εκκαθαριστικό ΕΝΦΙΑ της θανούσας", moves it to step 3 and removes "Ενημέρωση πελάτη". The second template, "Εξώδικη καταγγελία σύμβασης" (4 steps), was checked by script through the same flow.

**Changed relative to B (complete list)**
- The landing after sign-in is Σήμερα instead of Φάκελοι. The ready-screen CTA "Άνοιγμα φακέλων" became "Άνοιγμα του Σήμερα", with a hint about `/`.
- The sign-in panel has one added line: "Κάθε πρωί ξεκινάτε από το Σήμερα…".
- B's memo-style Σήμερα and its "+ χρόνος" pop-out (15/30/60 or from–to) are replaced by C's structure and the +15′/+30′ buttons. A from–to range is entered through the composer (pen button on the row).
- The header search input is now a palette trigger.
- Φάκελοι has "Νέος πελάτης" and "Νέος φάκελος" buttons. The client card has "Νέος φάκελος" and an empty state.
- In the composer's next-step box, the already scheduled chain step is shown, so the user does not create a duplicate.
- Template data has proposed day offsets, default owners, deadline flags and "Πώς" notes. Ευρετήριο › Πρότυπα shows them.
- The calendar day rows reuse the Σήμερα row, so +15′ and +30′ work there too.
- Accessibility fixes: arrow-key navigation, Home and End on the mini-month (roving tabindex, `aria-current="date"`, live agenda heading); a visible focus ring on the ink-filled selected day; out-of-month day colour changed from #8A8174 (3.84:1) to #6F675B (5.57:1); compact buttons and the header field use the 3.68:1 input border; a skip link; focus moves to `main` on navigation.

## Magic moment
- **Σήμερα (daily):** sign-in leads to Σήμερα. On first login the ready screen sits in between. The page shows 2 overdue, 6 for today and 11 for the next 4 days, grouped by owner, with +15′ and +30′ on every row.
  - Time-to-magic: **2 clicks and 2 prefilled fields** on first login (about 10 s), 1 click afterwards.
  - Logging time is **1 click**.
- **Client card:** `/`, then "βορ", then Enter gives ΒΟΡΤΥΠ with 2 active and 2 archived matters, the last note and the next step. Alternatively, 1 click on a client name in any Σήμερα row. That is **3 keystrokes and Enter**, or 1 click from Σήμερα.
- **Zero configuration felt:** from a client card, 1 click "Νέος φάκελος", 1 click "§ Κληρονομικό" (the template is preselected), type the title, then 1 click "Άνοιγμα φακέλου". That is **3 clicks and 1 field**, and six legally sequenced steps with owners, dates and how-to notes are already in place.

## Landing page (web): the sign-in screen
- **Headline (B):** "Οι φάκελοι του γραφείου, ταξινομημένοι όπως τους σκέφτεστε."
- **Sub-headline (B, plus one line):** the categories and procedure templates are already here, and each matter has its timeline and next step. "Κάθε πρωί ξεκινάτε από το Σήμερα: ό,τι εκκρεμεί, σε όλους τους φακέλους, με καταγραφή χρόνου σε ένα κλικ."
- **Proof points (ready screen):**
  - 13 νομικές κατηγορίες
  - 9 πρότυπα διαδικασιών
  - 18 φάκελοι σε 11 πελάτες, with history and steps
- **Primary CTA:** "Είσοδος", then "Άνοιγμα του Σήμερα".
- **Screenshot order for a demo:** S-WEB-1, 2, 3a, 3e, 5b, 7a, 8a, 11b, 12a, 12c, 15a.

## Onboarding
1. Sign in: 2 fields, 1 click.
2. "Το γραφείο σας είναι στημένο" (first login only): no fields, 1 click.
3. Σήμερα. **Total: 2 clicks and 2 fields to the first magic moment.**

Deferred, never presented as setup: users, rates, category and template edits (Ευρετήριο); client details other than the name; the Dropbox path.

## Key screens
Full inventory with states and routes: `SCREENS.md` (S-WEB-1 to S-WEB-16, 43 states, 86 screenshots in `shots/` at 1440 and 390 px). Prototype: `prototype/index.html` is one self-contained file with no network requests. "Today" is fixed to 14/12/2026, and the data resets on reload.

## Design system
`tokens.json` contains B's tokens unchanged, plus only what the C-derived and new parts need. Each addition is tagged `[C-derived]`, `[new]` or `[a11y]`:
- overlay scrim and overlay shadow for the palette
- layout entries for Σήμερα, the palette, Νέος φάκελος and Νέος πελάτης, and z-index layers
- the compact 28 px time button
- the active-option style (tint with a 3 px oxblood bar)
- the kbd style
- `onInk2` for counts on a selected category
- `outDay` for days outside the month
- focus specifications

Components:
- From B: top nav, taxonomy index, register line, file cover, folder card, timeline entry, inline composer, step list, ledger, mini-month.
- From C, redrawn: step row with +15′/+30′/pen, section head with count, logged-today panel, scope and grouping toggles, lookup palette.
- New: matter-picker combobox, category radio index, template card, sticky preview, editable step list with move, remove, undo and add, notice, possible-duplicate hint, empty-state box.

Accessibility (WCAG 2.2 AA):
- **Contrast:** every text pair passes in light and dark. The lowest light text pair is 5.57:1 (out-of-month days). Ink on paper is 16.19:1; oxblood on paper is 8.32:1; ink on the active-option tint is 14.97:1.
- **Palette:** a `dialog` with `aria-modal`. The rest of the app is `inert` while it is open. The input is a `combobox` with `aria-activedescendant` over a `listbox`. ↑/↓, Home/End, Enter and Esc work, Tab stays in the dialog, and focus returns to the invoking control on close. It opens from any screen except while typing in a field; ⌘/Ctrl+K works everywhere.
- **Matter picker on Σήμερα:** the same combobox pattern, with Esc to cancel.
- **Mini-month:** roving tabindex, arrows ±1 day and ±1 week, Home/End to the week start and end. The agenda heading is `aria-live`.
- **Step editing:** each control is labelled with the step text. Focus stays on the moved step's arrow, a live region announces the new position, and after removal focus goes to "Αναίρεση".
- **Focus:** a 2 px oxblood ring with 2 px offset everywhere. Inside the ink-filled selected day, the ring is inset with a paper halo. The palette input shows an oxblood underline.
- Deadlines carry the word "Προθεσμία" and overdue items "εκπρόθεσμο από …", so colour is never the only cue.
- Targets are at least 28 px, with primary controls at 36 to 44 px.

## Scorecard (1–5)
| Criterion | Score | Why |
|---|---|---|
| Clarity of value | 5 | The first screen answers "what is due and who has it". The taxonomy and the last-and-next-step view are one click away, and the template preview shows the zero-configuration claim before the matter even exists. |
| Time-to-magic | 5 | 2 clicks to Σήμερα on first login, 1 click to log time, `/` and 3 letters to any client, 3 clicks and 1 field to a fully stepped new matter. |
| Differentiation | 5 | B's case-file identity is intact. The template-driven new matter is the wedge made tangible, and no generic PM tool behaves this way. |
| Build cost (inverse) | 2 | B was already 3. This adds the palette with full combobox behaviour, Σήμερα grouping, one-click time, two forms, template instantiation with date rules, and step editing with undo. |
| Accessibility | 4 | The keyboard model is complete for the palette, picker and calendar, and contrast is high. Density on Σήμερα and the edit-mode step list at 200% zoom still need testing. |
| Brand fit | 5 | Calm, precise and paper-like. The C parts no longer look like an operator console. |
| Risk (inverse) | 3 | The template content is legal advice in product form and must be reviewed by a lawyer. The serif look may still read as old-fashioned to some. |
| **Total** | **29 / 35** | |

## Trade-offs and open issues
- **Template content must be reviewed by a lawyer before any demo.** That covers step order, the "Πώς" notes and the "6 months from death" note on the tax declaration. Proposed dates count from the opening date. A real build needs trigger dates (date of death, service date) so that deadline steps are computed from the legal event.
- **Reordering swaps dates with positions.** Dates stay in sequence, so a moved step takes its new slot's date. That suits ordinary steps but is wrong for a fixed legal deadline. In the build, steps flagged "Προθεσμία" should keep a pinned date.
- **There are two ways to pick a matter before logging:** B's "Σε ποιον φάκελο;" page from the header, and the combobox on Σήμερα. They use the same composer. Consider pointing the header button at the Σήμερα composer to keep one pattern.
- **`/` on the Greek keyboard layout needs checking on a Mac.** If it does not produce "/", ⌘K and the header field remain.
- **Mobile at 390 px:**
  - The five-item nav scrolls horizontally, and Ευρετήριο is off-screen.
  - Σήμερα rows wrap their time buttons under the title, so the page is long.
  - There is no bottom tab bar (deliberately B's pattern). Check this with Maria's actual phone use.
- The palette searches clients, matters and categories, not timeline text.
- The undo for a removed step lasts for the session only.
- The dark theme is specified and checked but not built.
- **Who it will not suit:** offices that want a modern, app-like look, and deadline-first litigation practices. For these, C's swimlanes or a court-diary view would serve better.
