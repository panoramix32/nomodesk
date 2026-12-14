# DESIGN DECISION — Gate G2
- **Date:** 14 Dec 2026
- **How the user viewed the options:** the three option prototypes were sent to him as HTML files in the chat ("Nomodesk option A / B / C") and the composed prototype as "Nomodesk selected design". **Confirmed they opened every option: no.** The user was away from his laptop and delegated the pick. The orchestrator opened screenshots of A (dashboard), B (matter timeline), C (Σήμερα) and of the composed design (Σήμερα, new matter from template) before deciding.
- **Web:** option B (Folio) with carry-overs from C. Mix, composed in `selected/`.
- **Mobile:** not applicable (web only, responsive).
- **User's words (verbatim):** "Γενικώς προχώρα μόνος σου επιλέγοντας τις δικές σου συστάσεις παντού." (14 Dec 2026, 18:35 Europe/Athens). This is a standing delegation, not a confirmation of this specific design.
- **Carry-overs from other options:** from C — Σήμερα as the first screen after sign-in, with its grouping (overdue, today, next 4 days; whole office or only me; by owner, by matter, list), the +15′ / +30′ one-click time buttons, the "logged today" panel, and the `/` lookup palette (extended to matters). Not carried over: C's shorthand capture syntax. New: Νέος πελάτης, Νέος φάκελος from a category procedure template, step editing on a template-opened matter.
- **Composed design confirmed:** `selected/` prototype sent to the user on 14 Dec 2026. User's confirmation (verbatim): none yet. Decided under the standing delegation; reasons in `web/COMPARISON.md`.
- **Design tokens of record:** `.forge/design/web/selected/tokens.json` → generated into `packages/ui-tokens`
- **Direction check after first UI wave:** pending. Because the user has not viewed the options, this check is the real confirmation point: show him the built screens after the first UI wave and get his words before the next UI wave.
- **Change log:** none.

## Open design issues carried into the spec
1. Template steps, "Πώς" notes and legal terms need a lawyer's review before any demo.
2. Template dates count from the day the matter opens, not from the legal event (for example date of death). The spec must let a template step anchor to an event date.
3. Moving a step changes its date; steps marked Προθεσμία must keep their date.
4. Two ways to pick a matter before logging (header "Νέα εγγραφή" page and the picker on Σήμερα): keep one.
5. `/` not verified on a Mac with the Greek keyboard layout; ⌘K and the header field are the fallback.
6. At 390px the navigation scrolls sideways and Σήμερα is long.
7. Dark theme specified in tokens, not built. Out of v1.
