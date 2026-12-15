# Subprocessors

Status: template. The roles below are what the Nomodesk deployment needs. No provider is named: the controller
chooses them and fills in the tables. A lawyer reviews the result. This list belongs to the
[data-processing agreement](dpa-template.md) and is checklist item 3 of the
[pre-production checklist](pre-production-checklist.md). Nomodesk is demo-only until that list is closed.

Roles in the agreement: the controller is the law office. The processor is the hosting operator.
A subprocessor is anyone the processor uses that can touch the controller's personal data.

The application itself makes no request to any third party: system fonts, no analytics, no error tracker, no CDN.

## What the controller must fill in

- The provider's legal name, address and country for every role that is used.
- Where the data is processed (country and data centre), and whether it stays in the EU.
- The date the provider was approved, and a link to its own data-processing terms.
- For every role that is not used, write "not used".

## Roles that can touch client data

| Role | What it does for Nomodesk | Personal data it can touch | Setting in the repository | Provider | Location | Approved |
| --- | --- | --- | --- | --- | --- | --- |
| Hosting operator (VPS) | Runs all containers, the database volume and the object-store volume | Everything in the system | The server itself | `[NAME]` | `[COUNTRY, DATA CENTRE]` | `[DATE]` |
| Offsite backup storage | Holds copies of the database dump and of the storage archive | Everything in the system. Encrypt with `age` before the copy leaves the host | `RCLONE_REMOTE`, `AGE_RECIPIENT` | `[NAME]` | `[COUNTRY]` | `[DATE]` |
| Mail provider | Sends invitations and password-reset mail | Staff name and email address, the link in the mail | `SMTP_URL`, `MAIL_FROM` | `[NAME]` | `[COUNTRY]` | `[DATE]` |

The mail provider applies only when mail is on. With `SMTP_URL` empty, no mail is sent and this role is "not used".

If the hosting operator runs the object store itself (the `storage` profile), the object store is part of the hosting role.
If an external S3 service is used instead, add it as its own row with `S3_ENDPOINT` as the setting.

## Roles that do not hold client data

Listed so that the controller's record is complete.

| Role | What it does | Data it sees | Notes |
| --- | --- | --- | --- |
| Domain and DNS provider | Holds the two domain names and their DNS records | The two host names | Choose any; no client data |
| Certificate authority | Issues the TLS certificates through Caddy's automatic HTTPS (ACME) | The two host names | No client data |
| Container registry | Holds the built application images for the deploy | Application code only | Built in the project's CI. No client data |

## Third parties that staff may involve

| Role | When | What leaves the server |
| --- | --- | --- |
| Calendar service of a device vendor | When staff subscribe a calendar to the iCal feed through a cloud service such as iCloud, the vendor's servers fetch the feed | Step titles with matter codes and due dates. Never client names, notes or file names |

This is the controller's decision, not the processor's. It is checklist item 10. The feed URL is a credential and anyone who holds it reads the titles.

## Changes

The processor tells the controller `[NUMBER]` days before it adds or replaces a subprocessor.
The controller may object in writing within `[NUMBER]` days. Keep every version of this list with its date.
