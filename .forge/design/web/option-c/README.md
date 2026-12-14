# Design option web-C — "Telegraph"
**Strategic hypothesis:** Put the magic moment on the first screen. After sign-in the user lands on "Σήμερα": every action due across all matters, one-click time entry (+15′/+30′), and a single "τι έγινε;" capture bar. One telegraphic line logs an event, a time range and the next action. Client lookup is one keystroke (`/`) away.

## Magic moment
- **Secondary moment first:** sign-in lands on Σήμερα. Overdue (2) and today (6) are shown grouped by owner, with the capture bar already focused. **0 clicks after sign-in.** Logging time on an action is **1 click** ("+15′").
- **Primary (client):** press `/`, type "βορ", press Enter. A side sheet shows the client's active and archived matters, each with last event and next action. Σήμερα stays behind it, so the user keeps their place. Alternatively, 1 click on a client under "Πρόσφατοι πελάτες".
- **Capture example:** `#Ραφαηλίδης 10:15-10:30 τηλ. με συμβολαιογράφο Δαμιανίδου, η υπογραφή επιβεβαιώθηκε για 22/12 >> ενημέρωση πελάτη αύριο @ΜΘ`
  - The live preview shows chips for client and suggested matter, 10:15–10:30 · 15′, Χρεώσιμο, and "Επόμενο: ενημέρωση πελάτη · 15/12 · ΜΘ".
  - Enter files the event in Φ-2026/033 and creates the next action.
- **Time-to-magic:** about 5 to 10 s. Target is under 60 s.

## Landing page (web): the sign-in screen
- **Headline:** "Μια γραμμή για ό,τι έγινε. Μια οθόνη για ό,τι εκκρεμεί."
- **Sub-headline:** "Μετά τη σύνδεση βλέπετε κατευθείαν τις ενέργειες της ημέρας σε όλους τους φακέλους."
- **Proof points:** a live-looking example line in the capture style; "κατευθείαν στις ενέργειες της ημέρας"; client lookup with `/`.
- **Primary CTA:** "Σύνδεση".
- **Screenshot order:** 01 sign-in, 02 Σήμερα, 07 one-line entry with preview, 08 saved, 03 `/` lookup, 04 client sheet, 05 matter, 15 week by owner.

## Onboarding
1. Sign in: 2 fields and 1 click.
2. You are on Σήμερα with the cursor in "τι έγινε;". A dismissible one-line legend explains `#πελ`, `10:15-10:30` / `30′`, `>>`, `@ΝΠ`, `18/12`, Enter and `/`.

**Total to magic: 1 click and 2 fields** for Σήμερα. For a client card add `/`, 3 letters and Enter, or 1 click. There is no tour and no setup screen.

Deferred: everything else. Settings opens on "Συντομεύσεις" (keyboard reference), with users, rates, categories and templates behind tabs.

## Key screens
Prototype: `prototype/index.html` (clickable, no backend, "today" fixed to 14/12/2026).
| Screen | Purpose |
|---|---|
| Σύνδεση | Message, example capture line, form |
| Σήμερα (first screen) | Capture bar with live parse preview, `#` client autocomplete, attachment, detail toggle (type, date, Dropbox link). Action list: overdue, today, next 4 days; scope Όλο το γραφείο / Μόνο εμένα; group Υπεύθυνος / Φάκελος / Λίστα. Per row: checkbox, +15′, +30′ and "…" to prefill the capture bar. Side panels: "Καταγράφηκαν σήμερα" with my total, "Πρόσφατοι πελάτες" |
| `/` αναζήτηση | Command-palette lookup across clients and matters; arrow keys, Enter, Esc |
| Καρτέλα πελάτη | Right side sheet (full screen on mobile): contact, Dropbox, "Τι έγινε με …;" button that prefills `#client`, active and archived matters with last and next |
| Υπόθεση | Capture bar scoped to the matter (green border); dense log table (date, time range, author, type, note, files, duration, non-billable mark); "Επόμενα" checklist by chain plus an inline one-line add ("κλήση πελάτη 17/12 @ΝΠ"); people; Dropbox |
| Νέα καταγραφή | Same capture bar as a focused screen (mobile FAB) with a syntax card |
| Πελάτες | Dense table; rows open the sheet |
| Ημερολόγιο | Month: grid of counts per day ("3 ενέργ.", "1 προθ.") with the selected day's list below. Week: **swimlanes per person** (who is loaded this week) |
| Οικονομικά | Inline KPI strip, pivot table (client by Oct/Nov/Dec hours and value, recorded invoices, unpaid), receipts mini-bars, **inline add row** for recording an invoice (external number), invoices table |
| Ρυθμίσεις | Shortcuts, users with @initials and rates, categories with their templates, iCal URL |

Mobile: bottom tab bar (Σήμερα, Πελάτες, central "+" capture, Ημερολόγιο, Οικονομικά); settings via the avatar. Action rows wrap their buttons under the title.

## Design system
`tokens.json` holds colour (light, plus dark specified), contrast, type, spacing, radius, shadow and motion.
- **Visual language:** white and graphite (#111412), one signal green (#0A6A4B) for "go" (commit, links, parsed chips), red only for overdue, amber for due today. Monospace (Menlo or SF Mono on Mac) only for codes, times, dates and durations; everything people wrote stays in sans. Small radii, high density, keycap hints.
- **Components:** capture bar (prompt, textarea, tools, live preview, autocomplete listbox), parse chip, dense action row with inline time buttons, palette, side sheet, log table, swimlane week, count-grid month, pivot table, inline add row, bottom tab bar with FAB.
- **Parser:** deterministic and rule-based (`#`, time range, `′`/`ώ`, `>>`, `@initials`, `dd/mm`, `αύριο`, Dropbox URL). **No AI.** Settings says so explicitly.
- **Accessibility:**
  - All text pairs pass AA, lowest 5.12:1 (the placeholder). Links and the commit button are 6.61:1. Input borders use #8C8C84 (3.39:1).
  - Every control is keyboard-reachable, `/` and Ctrl/⌘+K open search, Esc closes overlays, and the preview is an aria-live region. Due chips carry words ("σήμερα", "−3η · 11/12"), not colour alone.
  - Known gaps: the `#` autocomplete needs full combobox ARIA (aria-activedescendant) in the build; 12.5 px secondary text is the smallest across options; the +15′/+30′ buttons are 26 px tall (above the 24 px minimum, but tight).

## Scorecard (1–5)
| Criterion | Score | Why |
|---|---|---|
| Clarity of value | 4 | "What's due, log what you did" is obvious in 2 seconds. The capture syntax needs one look at the legend. |
| Time-to-magic | 5 | 0 clicks to Σήμερα, 1 click per time entry, 5 keystrokes to any client card. |
| Differentiation | 4 | No Greek or international legal tool found logs like this. The taxonomy is less visible than in B. |
| Build cost (inverse) | 3 | The parser with Greek normalisation, autocomplete, palette, sheet, keyboard model and edge cases (paragraph vs one-liner) all need tests. |
| Accessibility | 3 | Keyboard-first is a strength, but combobox ARIA and density need work. |
| Brand fit | 4 | Precise and fast, though more "tool for operators" than "tool for people who read contracts". |
| Risk (inverse) | 3 | Lawyers who write paragraphs may dislike Enter-to-submit (Shift+Enter is the escape) and the shorthand. A mis-parse that files an event under the wrong matter would hurt trust, which is mitigated by the always-visible preview. |
| **Total** | **26 / 35** | |

## Trade-offs
- The legal taxonomy and procedure templates sit in the background. They are shown as chain steps ("βήμα 3/4") and in Settings, not as the organising principle.
- Optimises the partner's and associates' daily loop at the expense of browsing and overview. There is no register, and clients are reached by search.
- Will not appeal to users who distrust shorthand, to those who prefer forms, or to anyone judging the product by how it looks at first glance rather than after a week of use.
