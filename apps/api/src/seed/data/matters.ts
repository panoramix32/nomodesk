// Matters (SPEC §9, §4.5). Dates are the prototype's; the seed shifts them to the seed day.
// Generated once from the `DATA` object and the template block of the design prototype
// (.forge/design/web/selected/prototype/index.html, lines 337 to 620); texts are copied exactly. All data is fictional.

export interface SeedMatter {
  key: string;
  /** Code in the prototype (reference day 2026-12-14); the seed derives the code from `seq` and the shifted opening year. */
  prototypeCode: string;
  seq: number;
  clientKey: string;
  categoryKey: string;
  templateKey: string | null;
  title: string;
  status: "active" | "archived";
  leadKey: string;
  openedOn: string;
  closedOn: string | null;
  /** Users and external associates on the matter. */
  peopleKeys: readonly string[];
  counterparty: string | null;
  dropboxRef: string;
  /** Hourly rate override in cents; null = the author's default rate. */
  rateCents: number | null;
}

export const SEED_MATTERS: readonly SeedMatter[] = [
  {
    "key": "m1",
    "prototypeCode": "Φ-2026/041",
    "seq": 41,
    "clientKey": "c1",
    "categoryKey": "enoch",
    "templateKey": "t4",
    "title": "Καταγγελία σύμβασης αποκλειστικής διανομής — Ηπειρωτική Διανομή Ο.Ε.",
    "status": "active",
    "leadKey": "MT",
    "openedOn": "2026-11-12",
    "closedOn": null,
    "peopleKeys": [
      "MT",
      "NP",
      "TL",
      "x1"
    ],
    "counterparty": "Ηπειρωτική Διανομή Ο.Ε. (πληρ. Ευάγγελος Ρίζος, δικηγόρος Ιωαννίνων)",
    "dropboxRef": "Πελάτες/ΒΟΡΤΥΠ/2026-041 Διανομή Ηπείρου",
    "rateCents": null
  },
  {
    "key": "m2",
    "prototypeCode": "Φ-2026/057",
    "seq": 57,
    "clientKey": "c1",
    "categoryKey": "etair",
    "templateKey": "t5",
    "title": "Αύξηση μετοχικού κεφαλαίου κατά €400.000 και τροποποίηση καταστατικού",
    "status": "active",
    "leadKey": "ES",
    "openedOn": "2026-11-20",
    "closedOn": null,
    "peopleKeys": [
      "ES",
      "TL",
      "KM"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/ΒΟΡΤΥΠ/2026-057 ΑΜΚ",
    "rateCents": null
  },
  {
    "key": "m3",
    "prototypeCode": "Φ-2025/112",
    "seq": 112,
    "clientKey": "c1",
    "categoryKey": "erg",
    "templateKey": null,
    "title": "Αξιώσεις πρώην πωλητή μετά από καταγγελία σύμβασης εργασίας",
    "status": "archived",
    "leadKey": "AP",
    "openedOn": "2025-10-02",
    "closedOn": "2026-06-30",
    "peopleKeys": [
      "AP",
      "MT"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/ΒΟΡΤΥΠ/2025-112 Εργατική",
    "rateCents": null
  },
  {
    "key": "m4",
    "prototypeCode": "Φ-2024/088",
    "seq": 88,
    "clientKey": "c1",
    "categoryKey": "enoch",
    "templateKey": null,
    "title": "Μίσθωση αποθήκης Σίνδου — σύνταξη και διαπραγμάτευση",
    "status": "archived",
    "leadKey": "MT",
    "openedOn": "2024-05-14",
    "closedOn": "2024-07-10",
    "peopleKeys": [
      "MT"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/ΒΟΡΤΥΠ/2024-088 Μίσθωση",
    "rateCents": null
  },
  {
    "key": "m5",
    "prototypeCode": "Φ-2026/033",
    "seq": 33,
    "clientKey": "c2",
    "categoryKey": "klir",
    "templateKey": "t1",
    "title": "Αποδοχή κληρονομιάς — ακίνητα Πολίχνης και Καλαμαριάς",
    "status": "active",
    "leadKey": "MT",
    "openedOn": "2026-09-22",
    "closedOn": null,
    "peopleKeys": [
      "MT",
      "NP",
      "TL",
      "x3"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Ραφαηλίδης Κ/2026-033 Κληρονομιά",
    "rateCents": null
  },
  {
    "key": "m6",
    "prototypeCode": "Φ-2026/062",
    "seq": 62,
    "clientKey": "c2",
    "categoryKey": "empr",
    "templateKey": null,
    "title": "Διόρθωση αρχικής κτηματολογικής εγγραφής — αγροτεμάχιο Λαγκαδά",
    "status": "active",
    "leadKey": "NP",
    "openedOn": "2026-11-28",
    "closedOn": null,
    "peopleKeys": [
      "NP",
      "TL",
      "x4"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Ραφαηλίδης Κ/2026-062 Κτηματολόγιο",
    "rateCents": null
  },
  {
    "key": "m7",
    "prototypeCode": "Φ-2026/049",
    "seq": 49,
    "clientKey": "c3",
    "categoryKey": "dsymv",
    "templateKey": "t6",
    "title": "Προδικαστική προσφυγή στην ΑΕΠΠ — διαγωνισμός οδοποιίας Π.Ε. Σερρών",
    "status": "active",
    "leadKey": "ES",
    "openedOn": "2026-11-26",
    "closedOn": null,
    "peopleKeys": [
      "ES",
      "MT"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Τεχνοδομή/2026-049 ΑΕΠΠ",
    "rateCents": null
  },
  {
    "key": "m8",
    "prototypeCode": "Φ-2025/097",
    "seq": 97,
    "clientKey": "c3",
    "categoryKey": "dsymv",
    "templateKey": null,
    "title": "Γνωμοδότηση επί όρων διακήρυξης — ανάπλαση κεντρικής πλατείας",
    "status": "archived",
    "leadKey": "ES",
    "openedOn": "2025-09-08",
    "closedOn": "2025-09-30",
    "peopleKeys": [
      "ES"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Τεχνοδομή/2025-097 Γνωμοδότηση",
    "rateCents": null
  },
  {
    "key": "m9",
    "prototypeCode": "Φ-2026/051",
    "seq": 51,
    "clientKey": "c4",
    "categoryKey": "gdpr",
    "templateKey": "t9",
    "title": "Συμμόρφωση GDPR — συμβάσεις εκτελούντων και πολιτική διατήρησης",
    "status": "active",
    "leadKey": "MT",
    "openedOn": "2026-11-04",
    "closedOn": null,
    "peopleKeys": [
      "MT",
      "AP"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Ιατρικό Καλαμαριάς/2026-051 GDPR",
    "rateCents": null
  },
  {
    "key": "m10",
    "prototypeCode": "Φ-2026/018",
    "seq": 18,
    "clientKey": "c4",
    "categoryKey": "enoch",
    "templateKey": null,
    "title": "Χρηματοδοτική μίσθωση ιατρικού εξοπλισμού — έλεγχος σύμβασης",
    "status": "archived",
    "leadKey": "MT",
    "openedOn": "2026-03-02",
    "closedOn": "2026-05-15",
    "peopleKeys": [
      "MT"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Ιατρικό Καλαμαριάς/2026-018 Leasing",
    "rateCents": null
  },
  {
    "key": "m11",
    "prototypeCode": "Φ-2026/059",
    "seq": 59,
    "clientKey": "c5",
    "categoryKey": "dioik",
    "templateKey": "t7",
    "title": "Ενδικοφανής προσφυγή κατά πράξης επιβολής προστίμου €8.000",
    "status": "active",
    "leadKey": "NP",
    "openedOn": "2026-11-30",
    "closedOn": null,
    "peopleKeys": [
      "NP",
      "KM"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Ελαιουργική/2026-059 Πρόστιμο",
    "rateCents": null
  },
  {
    "key": "m12",
    "prototypeCode": "Φ-2026/024",
    "seq": 24,
    "clientKey": "c5",
    "categoryKey": "erg",
    "templateKey": null,
    "title": "Κανονισμός εργασίας και συμβάσεις εποχικού προσωπικού",
    "status": "active",
    "leadKey": "AP",
    "openedOn": "2026-04-08",
    "closedOn": null,
    "peopleKeys": [
      "AP"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Ελαιουργική/2026-024 Κανονισμός",
    "rateCents": null
  },
  {
    "key": "m13",
    "prototypeCode": "Φ-2026/064",
    "seq": 64,
    "clientKey": "c6",
    "categoryKey": "empr",
    "templateKey": "t3",
    "title": "Αγορά διαμερίσματος στην Τούμπα — έλεγχος τίτλων",
    "status": "active",
    "leadKey": "NP",
    "openedOn": "2026-12-08",
    "closedOn": null,
    "peopleKeys": [
      "NP",
      "TL"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Κουτσογιάννη/2026-064 Τούμπα",
    "rateCents": null
  },
  {
    "key": "m14",
    "prototypeCode": "Φ-2026/045",
    "seq": 45,
    "clientKey": "c7",
    "categoryKey": "etair",
    "templateKey": null,
    "title": "Εγκατάσταση υποκαταστήματος αλλοδαπής εταιρείας στην Ελλάδα",
    "status": "active",
    "leadKey": "MT",
    "openedOn": "2026-11-16",
    "closedOn": null,
    "peopleKeys": [
      "MT",
      "KM",
      "x2"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Nordwind/2026-045 Υποκατάστημα",
    "rateCents": 18000
  },
  {
    "key": "m15",
    "prototypeCode": "Φ-2026/038",
    "seq": 38,
    "clientKey": "c8",
    "categoryKey": "ektel",
    "templateKey": "t8",
    "title": "Είσπραξη απαίτησης €18.740 — διαταγή πληρωμής και επιταγή",
    "status": "active",
    "leadKey": "AP",
    "openedOn": "2026-10-14",
    "closedOn": null,
    "peopleKeys": [
      "AP",
      "KM",
      "x5"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/ΑΡΓΩ/2026-038 Διαταγή",
    "rateCents": null
  },
  {
    "key": "m16",
    "prototypeCode": "Φ-2026/061",
    "seq": 61,
    "clientKey": "c9",
    "categoryKey": "enoch",
    "templateKey": null,
    "title": "Εξώδικη όχληση μισθωτή καταστήματος — καθυστέρηση μισθωμάτων",
    "status": "active",
    "leadKey": "NP",
    "openedOn": "2026-12-02",
    "closedOn": null,
    "peopleKeys": [
      "NP",
      "x5"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Μιχαηλίδου Α/2026-061 Μίσθωση",
    "rateCents": null
  },
  {
    "key": "m17",
    "prototypeCode": "Φ-2025/071",
    "seq": 71,
    "clientKey": "c10",
    "categoryKey": "klir",
    "templateKey": "t2",
    "title": "Δημοσίευση ιδιόγραφης διαθήκης και κήρυξη κυρίας",
    "status": "archived",
    "leadKey": "MT",
    "openedOn": "2025-06-10",
    "closedOn": "2025-11-21",
    "peopleKeys": [
      "MT",
      "TL"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Τσολάκης Ε/2025-071 Διαθήκη",
    "rateCents": null
  },
  {
    "key": "m18",
    "prototypeCode": "Φ-2026/066",
    "seq": 66,
    "clientKey": "c11",
    "categoryKey": "enoch",
    "templateKey": null,
    "title": "Γνωμοδότηση για ρήτρα αναπροσαρμογής τιμών σε σύμβαση προμήθειας",
    "status": "active",
    "leadKey": "MT",
    "openedOn": "2026-12-09",
    "closedOn": null,
    "peopleKeys": [
      "MT",
      "TL"
    ],
    "counterparty": null,
    "dropboxRef": "Πελάτες/Ευρωμεταλλική/2026-066 Γνωμοδότηση",
    "rateCents": null
  }
];

/** Named dates set on seeded matters (SPEC §9): the date of death of the Ραφαηλίδης inheritance, 14/07/2026. */
export const SEED_MATTER_ANCHOR_DATES: readonly { matterKey: string; label: string; valueOn: string }[] = [
  { matterKey: "m5", label: "Ημερομηνία θανάτου", valueOn: "2026-07-14" },
];
