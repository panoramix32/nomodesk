# Data-processing agreement: template

Status: template. It is not legal advice and it is not signed. A lawyer must review it before use.
Nomodesk is demo-only until the [pre-production checklist](pre-production-checklist.md) is closed.
This agreement is checklist item 3.

Text in square brackets, such as `[CONTROLLER NAME]`, is for the controller to fill in. Nothing here names a real company.

## What the controller must fill in

- The legal names, addresses and contact persons of both parties.
- The hosting operator: who runs the VPS, and where (country and data centre).
- The period of processing, the notice periods and the breach-notification time.
- Liability and governing law, as the reviewing lawyer advises.
- How the office's professional-secrecy duties apply to the processor's staff.
- The final list of subprocessors, in [subprocessors.md](subprocessors.md).
- The controller's lawful basis and its confirmation (see 3 below).

## 1. Parties and roles

- Controller: `[CONTROLLER NAME]`, the law office, `[ADDRESS]`, contact `[NAME, EMAIL]`.
- Processor: `[PROCESSOR NAME]`, the hosting operator, `[ADDRESS]`, contact `[NAME, EMAIL]`.

The controller decides why and how personal data is processed. The processor runs the Nomodesk system on the controller's
behalf and only on the controller's documented instructions.

## 2. Subject matter, nature and duration

- Subject matter: hosting and operating the Nomodesk practice-management system for the controller.
- Nature: storage, retrieval, backup, restore and deletion of the data below. The processor does not read the content.
- Purpose: the controller's management of its matters, clients, deadlines, time, calendar and finance records.
- Duration: from `[START DATE]` until the agreement ends (see 11 below).

## 3. Data and data subjects

Types of personal data held by the system:

- Clients and third parties named in matters: names, contact details, matter titles, timeline notes, linked references.
- Uploaded files attached to matters. These can contain any content, including special-category data.
- Staff: name, email, role, hourly rate, sign-in credentials (the password is stored as a hash), sessions, calendar-feed settings.
- Audit log: who did what and when, with the IP address and request id. It holds no names, titles or note text.
- Invoices and payments recorded by the office (amounts and references; the system does not issue invoices).

Data subjects: the office's clients, third parties named in matters, and the office's staff.

Special-category data can appear in notes and files. The controller's basis is Article 6(1)(b) and (f) and
Article 9(2)(f) GDPR (legal claims), as stated on the system's privacy page. The controller must confirm this: `[CONFIRMED BY, DATE]`.

## 4. Controller's instructions

- The processor processes the data only to provide the hosting service in 2 above, and only on written instructions.
- The processor tells the controller at once if it believes an instruction breaks data-protection law.
- Instructions given through the system's own functions (export, deletion, user removal) are instructions of the controller.

## 5. Confidentiality

Everyone at the processor with access to the system or the data is bound by confidentiality.
`[Describe how the controller's professional-secrecy duties are passed on.]`

## 6. Security measures

Delivered by the product:

- TLS for all traffic, HSTS, a strict content-security policy and security headers.
- Default-deny access, Argon2id password hashing, sessions with an idle and an absolute limit, rate limits on sign-in and other routes.
- An audit log of reads and writes that cannot be changed or deleted through the system.
- Uploads accepted only by type, stored under keys without file names, downloaded only through the authenticated API.
- No analytics, no error tracker and no third-party requests from the application.
- Secrets held only in the server's environment file.

To be provided by the processor, `[fill in]`:

- Disk encryption at rest on the server.
- Encrypted off-host backups, and the location and retention of the copies.
- A passed restore test, with the agreed recovery targets (the product's target is a 24-hour recovery point and a 2-hour recovery time).
- Operating-system patching, firewall and administrator-access controls.
- Where the data is stored: `[COUNTRY, DATA CENTRE]`.

## 7. Subprocessors

The processor may use only the subprocessors in [subprocessors.md](subprocessors.md).
It tells the controller `[NUMBER]` days before it adds or replaces one. The controller may object.
The processor binds each subprocessor to the same duties as this agreement and stays responsible for it.

## 8. Help with data-subject rights

The system has these functions for the controller. The controller uses them; the processor does not act on a request without instruction.

- Access and portability for a client: an administrator downloads a ZIP of the client's data and files.
- Erasure for a client: an administrator deletes the client. The rows and the stored files go. One audit row remains, without the name.
- Access for a staff user: the user downloads their own data.
- Erasure for a staff user: an administrator removes the user.
- Rectification: records are editable.

Retention in the system: audit rows 24 months (the setting `AUDIT_RETENTION_MONTHS`); sessions 12 hours idle and 7 days at most;
client, matter and file data until the controller deletes it. The processor passes a data-subject request it receives to the controller within `[NUMBER]` days.

## 9. Personal-data breaches

The processor tells the controller without undue delay, and at the latest within `[NUMBER]` hours of becoming aware of a breach.
The notice says what happened, which data and persons are affected, the likely consequences, and the measures taken.
The processor helps the controller with its duty to notify the authority and the data subjects.

## 10. Assistance and audits

The processor helps the controller with the data-protection impact assessment screening, prior consultation and security duties,
as far as it can with the information it has. The processor gives the controller the information needed to show compliance
and allows audits by the controller or its auditor: `[terms, notice, frequency, costs]`.

## 11. End of the agreement

At the end, at the controller's choice, the processor returns the data and then deletes it, including backups
after their retention ends (`[NUMBER]` days), and confirms in writing. `[Describe the export format and timing.]`

## 12. Transfers outside the EU and EEA

None without the controller's written approval and a valid transfer mechanism. The intended hosting is in the EU: `[CONFIRM]`.

## 13. Liability, term, governing law

`[To be settled with the reviewing lawyer.]`

## Signatures

| | Controller | Processor |
| --- | --- | --- |
| Name | `[NAME]` | `[NAME]` |
| Role | `[ROLE]` | `[ROLE]` |
| Date | `[DATE]` | `[DATE]` |
| Signature | | |
