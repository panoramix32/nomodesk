# RESEARCH — Nomodesk (working name), practice-management web platform for a small, mostly advisory Greek law office
> Steps 1–3 of the process: research the market → find winning ideas → differentiate. Cite every claim with a URL. Mark estimates as estimates.
> Written 2026-12-14. Regions: Greece first, Cyprus second.

**Assumptions used:** v1 is single-practice (about 5–10 users, all Mac), Greek UI, web only. AI, KYC, invoicing and court-diary tooling are out of scope for v1. DEFINE.md is draft 1.

**Evidence limits (read first):**
- Greek vendors (Qualex, DimSoft, Epsilon Net) publish no prices. Greek price points are NOT verified. Nothing below is an estimate of them.
- TMview/EUIPO/Hellenic trademark registers and domain WHOIS could not be queried (robots.txt blocked automated access, see section 6). Name verdicts rest on web search only.
- Review counts were not extracted. Complaints are the recurring themes on Capterra pages as summarised.
- Whether the Greek bar or the DPA has issued guidance on cloud storage of client files was not found.

## 1. Market map
| Alternative | Type | Target customer | Pricing | Signals of traction | Source |
|---|---|---|---|---|---|
| Qualex (Νομική Βιβλιοθήκη / NB) | Indirect (legal database with case folders, workflow diagrams, reminders and calendar sync; not a full practice manager) | Greek lawyers | Not published; sold by hours of access per 12 months plus licences, call sales | NB is the incumbent Greek legal publisher | [Qualex plans](https://qualex.gr/en-GB/sindromes), [plan FAQ](https://qualex.gr/en-GB/sindromes/sixnes-erotiseis) |
| DimSoft (Thessaloniki, since 1987) | Direct, local. Matter organisation, document generation, calendar, invoicing, myDATA submission, cadastre workflows | Greek lawyers and notaries | Subscription/licence, price not published | Listed as active | [Stanford legal tech index](https://techindex.law.stanford.edu/companies/dimsoft) |
| Epsilon Net "Smart Themida" | Adjacent. Web app for issuing invoices/receipts with myDATA link, plus calendar, per-meeting notes and client meeting history | Law offices, notaries, bailiffs | Not published | Epsilon Net is a large Greek accounting-software vendor | [Epsilon Net](https://epsilonnet.gr/en/eidos-logismikou/solutions-for-lawyers-notaries/) |
| Zygos Practice Management (Cyprus, since 1987) | Direct, Cyprus. Tasks and workflows, litigation calendaring, documents, KYC onboarding, PEP/sanctions screening, billing, entity administration, time tracking; English and Greek | Firms with 20–99 and 100–499 lawyers, corporate legal teams, CSPs | Not published | Only a vendor listing was found | [Legal Technology Hub](https://www.legaltechnologyhub.com/vendors/zygos-practice-management-by-zygos/) |
| Clio (Europe site) | Direct, international. Custom fields, e-signature, document storage, 100+ integrations | European law firms (examples shown are Belgium and Luxembourg) | Core from EUR 79 per user per month; higher tiers unpriced. US-side Capterra shows USD 49 per user per month (undated) | Capterra lists it prominently. Greek UI and EU hosting not stated on the page | [Clio EU](https://www.clio.com/eu/), [Capterra Clio pricing](https://www.capterra.com/p/105428/Clio/pricing) |
| Kleos (Wolters Kluwer) | Direct, European. Case and document management, time tracking, invoicing, secure file sharing, Office integration; Essential/Pro/Business | Law firms across Europe | Not published | Vendor claims over 30,000 lawyers across Europe; no Greece mention on the page | [Kleos](https://www.wolterskluwer.com/en-gb/solutions/kleos/customers) |
| Smokeball | Direct, international | Small US/AU firms | USD 49 Bill, USD 89 Boost per user per month; larger plans by quote (Capterra, copy retrieved 2026-11-18) | Capterra listing | [Capterra Smokeball](https://www.capterra.com/p/133656/smokeball/) |
| PracticePanther | Direct, international | Small US firms | USD 49 / 69 / 89 / 114 per user per month by tier (Capterra, copy retrieved 2026-12-08) | Capterra listing | [Capterra PracticePanther](https://www.capterra.com/p/140231/PracticePanther-Legal-Software/) |
| MyCase, LEAP, Actionstep | Direct, international | US/UK/AU firms | Not extracted; see comparison pages | Listed on Capterra | [Clio vs LEAP](https://www.capterra.com/compare/105428-147413/Clio-vs-LEAP), [Clio vs MyCase](https://www.capterra.com/compare/105428-115613/Clio-vs-MyCase) |
| Shared Apple Notes, Mac Calendar and Dropbox (current setup) | DIY | The design partner | Free | Real incumbent for this client | IDEA.md |
| ClickUp and 6–8 other generic tools | DIY/indirect | Generic teams | Not researched | Rejected by the design partner because configuration took too long | IDEA.md |

Not found: any Greek-language, advisory-first, zero-configuration product. Greek UI could be confirmed only for the local vendors (Qualex, DimSoft, Epsilon Net) and Zygos (English and Greek). For Clio, Kleos, Smokeball and PracticePanther it is not stated on the pages I read, so treat it as not confirmed. Which Cyprus firms use which CRM/KYC tool could not be established from open sources, apart from the Zygos listing.

## 2. Winning patterns (what demonstrably works)
Evidence base is thin: vendor pages and review summaries, not adoption data. Treat as hypotheses.
- **Time, billing and matter data in one place.** Both Smokeball's entry plan and Clio's positioning centre on time tracking, invoicing and matter management. Applicability: high; time entries and billable flag are already in v1. Sources: [Smokeball](https://www.capterra.com/p/133656/smokeball/), [Clio EU](https://www.clio.com/eu/).
- **Tiered per-user pricing with a low entry tier.** Clio, Smokeball and PracticePanther all sell per user per month in tiers, starting at roughly USD 49 or EUR 79. Applicability: medium; sets a price ceiling reference, though no Greek price evidence exists. Sources: [Clio](https://www.clio.com/eu/), [PracticePanther](https://www.capterra.com/p/140231/PracticePanther-Legal-Software/).
- **Local-market fit: tax-authority link and local language.** The Greek players that exist (DimSoft, Epsilon Net) compete on myDATA-linked invoicing and Greek workflows. Applicability: v1 should not compete there, but must not contradict it. Sources: [DimSoft](https://techindex.law.stanford.edu/companies/dimsoft), [Epsilon Net](https://epsilonnet.gr/en/eidos-logismikou/solutions-for-lawyers-notaries/).
- **Integrations with tools the firm already uses.** Clio sells 100+ integrations including Outlook, Google and Microsoft Office. Applicability: Dropbox links and an iCal feed in v1 fit this. Source: [Clio EU](https://www.clio.com/eu/).
- **Workflow and procedure diagrams.** Qualex offers case workflow diagrams with reminders. Applicability: validates the chained-actions idea but for court procedure. Source: [Qualex](https://qualex.gr/en-GB/sindromes).

## 3. Weak spots in the market (from reviews)
Capterra summaries, no counts available:
1. **Billing is the most common complaint.** For Clio: retainer lines missing from bills, no combined trust request and invoice, non-billable amounts not shown, manual payment plans. Smokeball: billing confusing, limited automation. PracticePanther: billing inflexible. Sources: [Clio reviews](https://www.capterra.com/p/105428/Clio/reviews/?page=13), [Smokeball](https://www.capterra.com/p/133656/smokeball/), [PracticePanther](https://www.capterra.com/p/140231/PracticePanther-Legal-Software/).
2. **Price, tier upsell and price rises.** Clio users complain features sit behind upgrades. Smokeball users cite recurring increases. PracticePanther per-user pricing is called expensive for small multi-user firms. Same sources.
3. **Clunky data entry and weak reports.** Clio data entry and reporting are called clunky or hard to customise. Source: [Clio reviews](https://www.capterra.com/p/105428/Clio/reviews/?page=13).
4. **Missing or weak document and email linking.** Clio: no email sync to matters, no OneDrive sync. PracticePanther: portal and document management lacking. Same Clio and PracticePanther pages.
5. **Performance, bugs, calendar sync, slow support (Smokeball, PracticePanther).** Same pages.
6. **Setup and configuration effort:** not a prominent theme in the Clio page I read ("few explicit learning-curve complaints"). The design partner's complaint about ClickUp-style configuration is therefore first-hand evidence from one person, not a market-wide finding. [Clio reviews](https://www.capterra.com/p/105428/Clio/reviews/?page=13)

Court-centric claim: Qualex features (court costs, legal deadlines, procedure flow) and Zygos (litigation calendaring, bailiff management) lean to litigation. Epsilon Net and DimSoft lean to invoicing and documents. I found no Greek tool positioned as advisory-first, but I have not exhaustively surveyed the market. Sources: [Qualex](https://qualex.gr/en-GB/sindromes), [Zygos](https://www.legaltechnologyhub.com/vendors/zygos-practice-management-by-zygos/).

## 3b. Segment size and willingness to pay
- **Greece:** 46,878 lawyers were eligible to vote across 63 bar associations in the Nov 2025 Athens-led bar elections (this is a voter roll, not a count of practising firms). [Protothema, 29 Nov 2025](https://www.protothema.gr/greece/article/1735012/anoigoun-aurio-oi-kalpes-gia-tous-46878-dikigorous-ton-63-dikigorikon-sullogon/). Number of law firms: not found. The profession is described as oversupplied, with small and solo practices struggling against large firms and slow adoption of case-management software. [Legal 500 guest editorial](https://www.legal500.com/intelligence/greece/law-department-performance/lawyering-in-greece-opportunities-challenges-and-the-path-forward)
- **Cyprus:** the Bar Association has more than 4,000 members, per the Attorney-General quoted in the Cyprus Mail (members, not necessarily practising advocates). [Cyprus Mail, 8 Sep 2025](https://cyprus-mail.com/2025/09/08/legal-profession-pillar-of-civic-life-in-cyprus). Number of firms: not found.
- **Willingness to pay:** no direct evidence for Greek lawyers was found. Indirect signals only: Greek vendors sell subscriptions (Qualex by access hours with instalments, DimSoft by subscription) and international tools charge USD 49 to EUR 79 or more per user per month. Qualex's offer of up to 12 interest-free instalments suggests price sensitivity (my inference). Plausible but unproven: a low entry tier is needed. Do not rely on a Greek revenue forecast until a few lawyers have been asked.
- **Blunt read:** large headcount (about 47k), but oversupplied, small-office, slow-adopting and price-sensitive. International tools are court-light but expensive and unlocalised; local tools are cheap-looking but invoicing- or database-led. The commercial case is credible as a niche, not proven. Validate with 5 to 10 paid pilots before building multi-tenant.

## 4. Differentiation options
| Option | Wedge | Who it wins | Defensibility | Build cost | Risk |
|---|---|---|---|---|---|
| A. Advisory-first, zero-config Greek tool | Client card shows all matters, last event and next action; Greek advisory taxonomy pre-loaded; no setup | Small advisory firms like the design partner (about 70% advisory) | Low technically; defensible through content (taxonomy, templates) and fit | Low | Copyable by DimSoft or Clio; Greek market small |
| B. Court-diary and e-filing depth | Deadlines, court calendars | Litigators | Qualex, Zygos, Kleos already there | High | Wrong segment |
| C. Invoicing with myDATA | Issue B2B e-invoices | Everyone obliged from 1 Oct 2026 | Low; Epsilon Net and DimSoft cover it | Medium plus liability | Crowded, regulatory |
| D. Cyprus KYC/AML CRM | Onboarding and screening | Cyprus corporate-service firms | Zygos incumbent | High | Out of v1 scope |
| E. AI over matter history (phase 2) | Ask questions of the timeline | Firms with structured data | Depends on data | Medium | Privilege and trust concerns |

**Recommended wedge: A.** Reason: it is the only option where the one verified customer need, from first-hand evidence, goes unserved by what I found, and it is cheap to prove. Competing on courts (B), invoicing (C) or KYC (D) means attacking funded incumbents in their strong area. A also keeps data structured for E later. Commercial caveat: the wedge is a positioning and content moat, not a technical one, so speed to a few paying design partners matters more than breadth. Support an invoicing link or export instead of building issuing.

## 5. Magic-moment candidates
1. **Click a client, see everything.** All matters (active and archived), last event, next action and Dropbox links on one screen. Time-to-magic: under 60 seconds from first login with seeded data. Pre-built: realistic Greek seed clients, matters in advisory categories, events and linked actions.
2. **"Today" across all matters.** One list of every action due, grouped by owner, with a one-click add of a time entry. Time-to-magic: under 30 seconds after login. Pre-built: seeded actions with due dates around today, owners, a few chained workflows.
3. (Optional) **Pre-loaded category chosen in one click.** Choosing "κληρονομικό" or "δημόσιες συμβάσεις" creates a matter with a suggested action chain. Time-to-magic: about 20 seconds. Pre-built: 6 to 8 category templates.

## 6. Compliance points shaping the build
- **GDPR roles:** the law office is controller; the hosting provider is a processor, so a data-processing agreement, subprocessor list, breach procedure and transfer safeguards are needed. [Slide deck on cloud legal issues, July 2023](https://sbe.org.gr/wp-content/uploads/2024/10/nomika-zitimata-cloud.pdf). This source does not address lawyer–client privilege.
- **Code of conduct on lawyers' data processing:** a draft was put to consultation in 2020, treating lawyers and bars as controllers and complaints going to the Hellenic DPA. Final adoption status not verified. [Lawspot, 2020](https://www.lawspot.gr/nomika-nea/prosopika-dedomena-kai-dikigoroi-se-diavoyleysi-o-kodikas-deontologias-gia-tin/)
- **Privilege sensitivity:** the Athens Bar has argued before that traceable records of who engaged a lawyer undermine privilege, and that some data are sensitive. [Lawspot, 2017](https://www.lawspot.gr/nomika-nea/dsa-zitimata-prostasias-prosopikon-dedomenon-apo-tin-ypohreotiki-hrisi-pos-apo-dikigoroys/). Build implication (my inference): keep EU-only hosting, avoid third-party analytics and error trackers that receive matter text, and keep client names out of logs.
- **US CLOUD Act risk:** the same deck notes the Act can compel US providers, and EDPB/EDPS found it in conflict with GDPR. Implication (my inference): choose an EU-owned host and note that Dropbox is a US provider, so v1 should store links, not files. [Slide deck](https://sbe.org.gr/wp-content/uploads/2024/10/nomika-zitimata-cloud.pdf)
- **No Greek bar or DPA guidance on cloud storage of client files was found.** Ask the design partner's bar association. Not verified.
- **myDATA/AADE:** lawyers issuing B2B tax documents must use compliant e-invoicing from 1 Oct 2026 (QR code and authentication ID; handwritten documents not allowed). The page does not address tools that only record. [Lawspot](https://www.lawspot.gr/nomika-nea/upokhreose-elektronikes-timologeses-apo-dikegorous-dieukriniseis-apo-ton-dsa/). Implication: a tool that records invoices without issuing them sits outside the obligation as far as the source shows, but I could not confirm this from AADE text. Label the field "recorded invoice" and let the user enter the issuing app's reference number. Confirm with the firm's accountant.
- **Build changes from this section:** DPA template, EU host, access audit log, per-client export and deletion, no third-party trackers, link-only Dropbox in v1.

## 7. Name check
Method limits: EUIPO/TMview and the Hellenic Industrial Property Organisation could not be queried (TMview fetch blocked by robots.txt), and nomodesk.com, .gr and .eu could not be fetched either (robots unreachable, which is not a finding about availability). I found no registrar or WHOIS signal. These checks remain to do manually.

| Name | Findings | Verdict |
|---|---|---|
| **Nomodesk** | A web search for the exact name returned no company or product using it. Nearest neighbour is **Nomadesk** (Ghent, Belgium): a secure collaboration and file-sharing platform for sensitive information with EU hosting or on-premises, which is one letter different, nearly identical in sound and adjacent in function (private data handling). [Nomadesk](https://nomadesk.com/about), [search result](https://nomadesk.com). Other similar names seen: LawDesk on Capterra ([link](https://www.capterra.com/p/10042801/LawDesk/)), Infoset Nomos (legal info, [link](https://techindex.law.stanford.edu/companies/infoset-nomos)). "Nomos" is a common Greek word for law, so the prefix is weakly distinctive. Trademark and domain status unverified. | **Risky** (not "clear" because of Nomadesk and unverified registers; not "blocked" because no exact hit was found) |
| Fakelos | "Φάκελος" is the ordinary Greek word for file/folder, so the name is descriptive and hard to protect, and likely crowded. Web search found no legal product with this name, but the register was not checked. | **Risky, unverified** |
| Praxis Legal | Web search found no product by this name, but "Praxis" is a common word used by many firms, so collisions are likely in the legal class. Register not checked. | **Risky, unverified** |

**Next step before any repo or domain is named:** run TMview (EUIPO plus Greek and Cypriot offices) in classes 9, 42 and 45, and WHOIS/registrar checks for the three domains. A trademark attorney should clear the shortlist. Consider a name unrelated to "Nomadesk", for example a Greek-word coinage, since a one-letter difference to an established EU privacy-focused vendor is the strongest risk found.

## Confidence
Medium for competitor feature and price data on international tools (retrieved from Capterra summaries, undated). Low for Greek prices, willingness to pay and Cyprus tools (not published or not found). Low-to-medium for naming (no register access).
