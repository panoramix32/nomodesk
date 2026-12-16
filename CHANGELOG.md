# Changelog

## v0.1.0 — 2026-12-16

First release of Nomodesk: a web application in Greek for one small law office, used in Safari or Chrome on a Mac and usable on a phone screen. **This is a demonstration release.** It runs on fictional data and is not cleared for real client data (see "Known limits").

### What it does

**Σήμερα (Today)**
- Shows every open step that is overdue, due today or due in the next four days, for the whole office or only for you, grouped by person, by matter or as one list.
- A step is ticked off with one click and can be put back with "Αναίρεση".
- +15′ and +30′ record time on a step with one click. All clicks of one person on one step on one day add up to a single timeline entry.
- "Τι έγινε σήμερα;" opens a matter picker and then a form to write a timeline entry; the pen button on a step opens the same form for that step's matter.
- A panel lists what was recorded today, with your minutes and the office's.

**Φάκελοι (Matters)**
- The register lists active matters by client or by legal category, with each matter's latest entry and next step. Clients with overdue work come first.
- The client card shows a client's details, all matters, the latest entry and the next step of each.
- The matter page shows the timeline, the steps in their chain, the people on the matter and the time recorded.
- A timeline entry holds a note, a date, optional from–to times, a kind (call, meeting, filing and so on), a billable mark, links (Dropbox, e-mail or other web addresses) and uploaded files. Its author or an administrator can edit or delete it, change its links and remove single files.
- New client, with a hint when a client of a similar name exists. Client details can be edited.
- New matter, opened from a legal category and a procedure template. The steps of the template are laid out with a proposed owner and date before the matter is opened; a template can use a named date such as the date of death.
- Steps can be edited, reordered, removed, added and marked as a deadline. A deadline keeps its exact date; other steps that land on a weekend move to Monday.
- A matter can be archived and reopened. An archived matter is read-only.
- A lookup opens with "/" or ⌘K from any screen and finds clients and matters by name, code, title or category, without regard to accents or capitals.

**Ημερολόγιο (Calendar)**
- Month and week views of steps and deadlines, with the entries recorded on the selected day. The selected day can be moved with the arrow keys.
- +15′ and +30′ work on the steps of the selected day.
- Each user can create a personal subscription link for Mac Calendar (iCal). The link is shown once, can be replaced or withdrawn at any time, and carries step titles, matter codes and the name of each step's owner, never a client name or a note.

**Οικονομικά (Finance)**
- A statement for the current month: billable and non-billable time, receipts, and the amount outstanding on recorded invoices.
- Billable time per client for the last three months, valued at the rate that applied when each entry was made.
- Invoices are recorded, not issued: number, date, client, net amount and VAT. Receipts are recorded against an invoice, which then reads unpaid, partly paid or paid. Receipts per month for six months.
- An administrator can delete a recorded invoice or receipt.

**Ευρετήριο (Index and settings)**
- Legal categories: add, rename, archive; each shows how many matters and templates it has.
- Procedure templates: add, edit, archive. A template that no lawyer of the office has marked as reviewed says so wherever it is offered.
- Users and hourly rates: invite a colleague, edit details and rate, make or unmake an administrator, deactivate and reactivate. External associates are kept as records without a login.
- An access log for administrators: who read or changed which client's data, and when.
- Only administrators can change anything here; other users can read categories, templates and users.

**Accounts and security**
- Sign-in with e-mail and password; sign-out; "forgot password" by a link valid for 60 minutes; invitations by a link valid for 7 days. There is no public sign-up.
- Passwords have 12 to 128 characters. A session ends after 12 hours without use and after 7 days in any case. Setting a new password ends the other sessions and cancels older links.
- Repeated failed sign-ins and password-reset requests are limited per account and per network address.
- Every user sees every client and matter. Administrators additionally manage users, rates, categories and templates, delete invoices, and export or delete clients.
- Uploaded files are accepted by what they contain, not by their name: PDF, Word, Excel, PowerPoint, Outlook messages, JPEG, PNG and plain text, up to 20 MB each, ten per entry, 5 GB for the office. Files can only be downloaded by a signed-in user, and each download is logged.
- The application makes no request to any third party: no analytics, no tracking, no external fonts. The only cookie is the session cookie.

**Data protection controls**
- Reads and changes of client and matter data are written to an access log, which keeps 24 months and cannot be edited.
- An administrator can download everything held about one client as a ZIP file (data, access log, files) and can delete a client with all matters, entries, files, invoices and receipts after typing the client's exact name.
- Every user can download the data held about themselves.
- Pages for terms, privacy and cookies are included.

**Operations**
- Runs on one server with Docker: the application, a PostgreSQL database, file storage and a web front that obtains its own HTTPS certificate.
- Commands for the operator: load the demonstration data, create the office and its first administrator on an empty server, set a user's password without e-mail.
- Scripts to deploy a version with automatic rollback, to back up and to restore. A copy of a backup to another location is refused unless it is encrypted or the operator explicitly allows an unencrypted one.
- `docs/deploy.md` describes installation and operation; `docs/pre-production-checklist.md` lists what must be done before real client data.

### Known limits

**Demonstration only**
- The release is for fictional data. It is not cleared for real client data until every item of `docs/pre-production-checklist.md` is closed. Among them: a lawyer's review of the nine procedure templates, a data-processing agreement, an EU host with encrypted disks and encrypted off-site backups, a restore that has been tested, and an external security review.
- The pages for terms, privacy and cookies are drafts and are marked as such.
- The procedure templates are proposals that no lawyer has reviewed. Dates they produce are suggestions; public holidays are not taken into account.
- A new office created on an empty server starts without legal categories and templates; an administrator adds them. Only the demonstration data comes with the ready-made set.

**Not in v0.1.0**
- Writing a timeline entry from a calendar row (the pen button exists on Σήμερα only).
- Client exports above about 500 MB: the export is assembled in the browser's memory.
- Protection against two administrators saving the same template at the same time: the later save wins.
- A screen for removing a staff member's login and personal details; deactivating a user is available.
- A mobile app, an English interface, issuing invoices or a connection to myDATA, e-mail reminders, virus scanning of uploads, search inside timeline text.

**Behaviour to know about**
- If the answer to a +15′ or +30′ click is lost, the row says that the outcome is unknown and offers "Δοκιμή ξανά", which does not count the click twice. That protection ends if the page is reloaded, in another tab, after about 24 hours, or if the button is pressed afresh instead; the row always shows the total held by the server, so a double record is visible and can be corrected.
- Unsaved changes in the step editor are lost if the browser's Back button is pressed. Reloading, closing the tab and links inside the application ask first.
- A calendar subscription link works without a password for whoever holds it. Step titles then leave the server to every device that subscribes, and to Apple if the calendar is added through iCloud.
- Someone who floods the sign-in page from many network addresses can keep new sign-ins from succeeding while the flood lasts. People who are already signed in are not affected.
- v0.1.0 is to be published on IPv4 only: the two host names get A records and no AAAA record. With an AAAA record, everyone who connects over IPv6 would look like one and the same network address to the application; the deploy script warns if it finds one.
- For a few thousandths of a second after a password is changed, an older reset link that was still valid could overwrite it. The account's owner is signed out in that case and would notice.
- In one rare case a retried save answers with an error and saves nothing: when a time record more than 24 hours old is retried at the very moment an administrator deletes that client. Repeating the action works.
- Backups are not monitored: nobody is alerted if one fails, unless the operator sets that up.
- The acceptance checks run automatically in Chromium, Firefox and WebKit, but three places have not been looked at in Safari itself: Οικονομικά without data on a phone-size screen, the person selector of the entry form, and the stacked tables of invoices and users.
