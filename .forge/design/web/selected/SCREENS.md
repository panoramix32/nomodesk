# Screen inventory — Nomodesk · web · selected (Folio, B + C)

Prototype: `prototype/index.html`. Screenshots: `shots/<id><state>-<slug>-1440.png` and `-390.png` (43 states × 2 widths = 86 files). Origin: **B** = option B, **C** = from option C redrawn in B's language, **New** = drawn for the first time here.

| ID | Screen (origin) | States shown | How it is reached |
|---|---|---|---|
| S-WEB-1 | Σύνδεση (B) | Default, demo credentials prefilled | Open the file, or `#/signin` |
| S-WEB-2 | Το γραφείο σας είναι στημένο (B) | First login only; the CTA now opens Σήμερα | "Είσοδος" on the first sign-in |
| S-WEB-3 | Σήμερα, first working screen (C structure, B look) | a by owner (default) · b by matter · c flat list · d "Μόνο εμένα" with the empty overdue state · e after one-click +15′ (row note, highlighted log row, toast) | "Είσοδος" on any later sign-in, "Άνοιγμα του Σήμερα" on S-WEB-2, nav "Σήμερα", the Nomodesk mark |
| S-WEB-4 | Σήμερα · log what I did (B composer + matter picker) | a matter picker open · b filtered and arrow-selected · c composer opened from a step, with "mark this step done" · d saved, entry at the top of "Καταγράφηκαν σήμερα" | Click "Τι έγινε σήμερα;" or the pen button on any step row |
| S-WEB-5 | Lookup palette (C, redrawn) | a empty query: recent clients and matters with steps today · b results for clients and matters with an active option · c no result, offering "Νέος πελάτης «…»" | `/` or ⌘/Ctrl+K from any screen, or a click on the header field "Πελάτης ή φάκελος" |
| S-WEB-6 | Φάκελοι register (B) | a by client · b by category · c filtered to § Κληρονομικό (index on desktop, select on mobile) | Nav "Φάκελοι" |
| S-WEB-7 | Καρτέλα πελάτη (B + empty state) | a populated (ΒΟΡΤΥΠ: 2 active, 2 archived) · b new client with no matter, showing "Νέος φάκελος" | Any client name, a palette result, or saving S-WEB-10 with "Αποθήκευση" |
| S-WEB-8 | Υπόθεση, three columns (B) | a timeline · b inline composer filled · c entry saved and highlighted · d chain in progress (Φ-2026/033, 3 of 6 done), reached by keyboard through the palette | Folder card, register line, any matter code, palette |
| S-WEB-9 | Νέα εγγραφή, global (B) | a "Σε ποιον φάκελο;" picker · b composer on the chosen matter | Header button "Νέα εγγραφή" |
| S-WEB-10 | Νέος πελάτης (New) | a empty, focus in name · b validation error · c possible-duplicate hint · d filled (Ελπίδα Νικολαΐδου) | "Νέος πελάτης" on Φάκελοι, "Νέος πελάτης «…»" in the palette, link on S-WEB-11 |
| S-WEB-11 | Νέος φάκελος from the taxonomy (New) | a category choice with the client preset · b § Κληρονομικό → "Αποδοχή κληρονομιάς" selected, live preview of 6 steps with owner, date and "Πώς" · c category without a template (§ Οικογενειακό) | "Νέος φάκελος" on the client card, its empty state, Φάκελοι, the palette, the Νέα εγγραφή page, or "Αποθήκευση και νέος φάκελος" on S-WEB-10 |
| S-WEB-12 | Υπόθεση opened from a template (New) | a steps laid out in edit mode with the "opened with template" notice · b after add, 4 × move up and remove, with "Αναίρεση" · c saved, back to the read view | "Άνοιγμα φακέλου" on S-WEB-11; "Επεξεργασία" on any chain in S-WEB-8 |
| S-WEB-13 | Ημερολόγιο, month (B + arrow keys) | a today selected · b moved to 22/12 with arrow keys, focus ring on the selected day | Nav "Ημερολόγιο" |
| S-WEB-14 | Ημερολόγιο, week (B) | Next 7 days, one row per day | "Εβδομάδα" toggle on S-WEB-13 |
| S-WEB-15 | Οικονομικά (B) | a statement and ledgers · b "Καταγραφή τιμολογίου" form open | Nav "Οικονομικά" |
| S-WEB-16 | Ευρετήριο και ρυθμίσεις (B) | a categories · b templates with timing, default owner and "Πώς" notes · c users, rates, external associates | Nav "Ευρετήριο" |
