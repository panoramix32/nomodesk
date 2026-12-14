// Categories and procedure templates (SPEC §9, §4.4).
// Generated once from the `DATA` object and the template block of the design prototype
// (.forge/design/web/selected/prototype/index.html, lines 337 to 620); texts are copied exactly. All data is fictional.

export type OwnerKey = "lead" | string;

export interface SeedCategory {
  key: string;
  name: string;
  groupName: string;
}

export interface SeedTemplateStep {
  title: string;
  offsetValue: number;
  offsetUnit: "days" | "months";
  /** Label of the template's named date this step counts from; null counts from the opening date. */
  anchorLabel: string | null;
  /** `lead` or the key of the user who owns the step. */
  ownerKey: OwnerKey;
  deadline: boolean;
  how: string | null;
}

export interface SeedTemplate {
  key: string;
  categoryKey: string;
  name: string;
  /** Named dates of the template. */
  anchors: readonly string[];
  steps: readonly SeedTemplateStep[];
}

export const SEED_CATEGORIES: readonly SeedCategory[] = [
  {
    "key": "enoch",
    "name": "Ενοχικό",
    "groupName": "Αστικό"
  },
  {
    "key": "empr",
    "name": "Εμπράγματο",
    "groupName": "Αστικό"
  },
  {
    "key": "klir",
    "name": "Κληρονομικό",
    "groupName": "Αστικό"
  },
  {
    "key": "oik",
    "name": "Οικογενειακό",
    "groupName": "Αστικό"
  },
  {
    "key": "etair",
    "name": "Εταιρικό",
    "groupName": "Εμπορικό"
  },
  {
    "key": "pnevm",
    "name": "Πνευματική ιδιοκτησία",
    "groupName": "Εμπορικό"
  },
  {
    "key": "gdpr",
    "name": "Προστασία δεδομένων",
    "groupName": "Εμπορικό"
  },
  {
    "key": "erg",
    "name": "Εργατικό",
    "groupName": "Εργατικό & κοινωνική ασφάλιση"
  },
  {
    "key": "dioik",
    "name": "Διοικητικό",
    "groupName": "Δημόσιο"
  },
  {
    "key": "dsymv",
    "name": "Δημόσιες συμβάσεις",
    "groupName": "Δημόσιο"
  },
  {
    "key": "foro",
    "name": "Φορολογικό",
    "groupName": "Δημόσιο"
  },
  {
    "key": "ektel",
    "name": "Αναγκαστική εκτέλεση",
    "groupName": "Δικονομικό"
  },
  {
    "key": "poin",
    "name": "Ποινικό οικονομικό",
    "groupName": "Δικονομικό"
  }
];

export const SEED_TEMPLATES: readonly SeedTemplate[] = [
  {
    "key": "t1",
    "categoryKey": "klir",
    "name": "Αποδοχή κληρονομιάς",
    "anchors": [
      "Ημερομηνία θανάτου"
    ],
    "steps": [
      {
        "title": "Πιστοποιητικά θανάτου και πλησιεστέρων συγγενών",
        "offsetValue": 3,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "TL",
        "deadline": false,
        "how": "Από τον δήμο της τελευταίας κατοικίας· το πλησιεστέρων συγγενών εκδίδεται και ηλεκτρονικά μέσω gov.gr."
      },
      {
        "title": "Πιστοποιητικό μη δημοσίευσης διαθήκης",
        "offsetValue": 7,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "TL",
        "deadline": false,
        "how": "Από τη γραμματεία του Ειρηνοδικείου και του Πρωτοδικείου της τελευταίας κατοικίας του θανόντος."
      },
      {
        "title": "Δήλωση φόρου κληρονομιάς (myPROPERTY)",
        "offsetValue": 6,
        "offsetUnit": "months",
        "anchorLabel": "Ημερομηνία θανάτου",
        "ownerKey": "NP",
        "deadline": true,
        "how": "Μέσω myPROPERTY. Η δήλωση υποβάλλεται μέσα σε 6 μήνες από τον θάνατο (κάτοικος ημεδαπής)."
      },
      {
        "title": "Ενημέρωση πελάτη για υπογραφή",
        "offsetValue": 28,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": "Κλείσιμο ημερομηνίας με τον συμβολαιογράφο και λίστα εγγράφων που φέρνει ο πελάτης."
      },
      {
        "title": "Πράξη αποδοχής στον συμβολαιογράφο",
        "offsetValue": 35,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": "Με το αποδεικτικό της δήλωσης φόρου και τα αποσπάσματα κτηματολογικού διαγράμματος."
      },
      {
        "title": "Καταχώριση στο Κτηματολόγιο",
        "offsetValue": 60,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "TL",
        "deadline": false,
        "how": "Αίτηση καταχώρισης στο Κτηματολογικό Γραφείο της περιοχής κάθε ακινήτου."
      }
    ]
  },
  {
    "key": "t2",
    "categoryKey": "klir",
    "name": "Δημοσίευση διαθήκης",
    "anchors": [],
    "steps": [
      {
        "title": "Αίτηση δημοσίευσης",
        "offsetValue": 5,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": "Στο Ειρηνοδικείο της τελευταίας κατοικίας, με το πρωτότυπο της διαθήκης."
      },
      {
        "title": "Πρακτικό δημοσίευσης",
        "offsetValue": 30,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Κήρυξη κυρίας (αν ιδιόγραφη)",
        "offsetValue": 60,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": "Αίτηση στο Μονομελές Πρωτοδικείο· απαιτείται για την ιδιόγραφη διαθήκη."
      }
    ]
  },
  {
    "key": "t3",
    "categoryKey": "empr",
    "name": "Έλεγχος τίτλων ακινήτου",
    "anchors": [],
    "steps": [
      {
        "title": "Παραλαβή τίτλων πωλητή",
        "offsetValue": 2,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": "Συμβόλαια και μεταγραφές του πωλητή από το αρχικό κτήσης και μετά."
      },
      {
        "title": "Έρευνα στο Κτηματολογικό Γραφείο",
        "offsetValue": 5,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "TL",
        "deadline": false,
        "how": "Έλεγχος μεταγραφών και βαρών στο όνομα του πωλητή."
      },
      {
        "title": "Πιστοποιητικό βαρών και διεκδικήσεων",
        "offsetValue": 7,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "TL",
        "deadline": false,
        "how": null
      },
      {
        "title": "Γνωμάτευση τίτλων",
        "offsetValue": 10,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": "Γραπτή γνωμάτευση προς τους αγοραστές πριν από το προσύμφωνο."
      }
    ]
  },
  {
    "key": "t4",
    "categoryKey": "enoch",
    "name": "Εξώδικη καταγγελία σύμβασης",
    "anchors": [],
    "steps": [
      {
        "title": "Γνωμοδότηση",
        "offsetValue": 5,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": "Έλεγχος των ρητρών καταγγελίας και των προθεσμιών της σύμβασης."
      },
      {
        "title": "Σύνταξη εξωδίκου",
        "offsetValue": 10,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": "Ρητή αναφορά στον λόγο καταγγελίας και στην ημερομηνία λήξης της σύμβασης."
      },
      {
        "title": "Επίδοση",
        "offsetValue": 14,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "KM",
        "deadline": false,
        "how": "Μέσω δικαστικού επιμελητή· η έκθεση επίδοσης επισυνάπτεται στο χρονολόγιο."
      },
      {
        "title": "Απάντηση και διαπραγμάτευση",
        "offsetValue": 30,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": "Καταγραφή της απάντησης της άλλης πλευράς και των προτάσεων διακανονισμού."
      }
    ]
  },
  {
    "key": "t5",
    "categoryKey": "etair",
    "name": "Αύξηση μετοχικού κεφαλαίου Α.Ε.",
    "anchors": [],
    "steps": [
      {
        "title": "Πρόσκληση Γ.Σ.",
        "offsetValue": 5,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Απόφαση Γ.Σ.",
        "offsetValue": 25,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Βεβαίωση καταβολής",
        "offsetValue": 30,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "KM",
        "deadline": false,
        "how": null
      },
      {
        "title": "Καταχώριση στο ΓΕΜΗ",
        "offsetValue": 45,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      }
    ]
  },
  {
    "key": "t6",
    "categoryKey": "dsymv",
    "name": "Προδικαστική προσφυγή (ΑΕΠΠ)",
    "anchors": [],
    "steps": [
      {
        "title": "Κατάθεση προσφυγής",
        "offsetValue": 1,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": true,
        "how": null
      },
      {
        "title": "Απόψεις αναθέτουσας",
        "offsetValue": 10,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Υπόμνημα",
        "offsetValue": 15,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": true,
        "how": null
      },
      {
        "title": "Εξέταση",
        "offsetValue": 20,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Απόφαση",
        "offsetValue": 30,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      }
    ]
  },
  {
    "key": "t7",
    "categoryKey": "dioik",
    "name": "Ενδικοφανής προσφυγή",
    "anchors": [],
    "steps": [
      {
        "title": "Παραλαβή πράξης",
        "offsetValue": 1,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Σύνταξη προσφυγής",
        "offsetValue": 10,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Κατάθεση εντός προθεσμίας",
        "offsetValue": 20,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": true,
        "how": null
      },
      {
        "title": "Παρακολούθηση απόφασης",
        "offsetValue": 60,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      }
    ]
  },
  {
    "key": "t8",
    "categoryKey": "ektel",
    "name": "Διαταγή πληρωμής και εκτέλεση",
    "anchors": [],
    "steps": [
      {
        "title": "Αίτηση διαταγής",
        "offsetValue": 5,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Έκδοση",
        "offsetValue": 20,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Επίδοση με επιταγή",
        "offsetValue": 30,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "KM",
        "deadline": false,
        "how": null
      },
      {
        "title": "Προθεσμία ανακοπής",
        "offsetValue": 45,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": true,
        "how": null
      },
      {
        "title": "Κατάσχεση",
        "offsetValue": 60,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      }
    ]
  },
  {
    "key": "t9",
    "categoryKey": "gdpr",
    "name": "Συμμόρφωση GDPR",
    "anchors": [],
    "steps": [
      {
        "title": "Χαρτογράφηση επεξεργασιών",
        "offsetValue": 10,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Συμβάσεις εκτελούντων",
        "offsetValue": 20,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Πολιτικές",
        "offsetValue": 35,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      },
      {
        "title": "Εκπαίδευση προσωπικού",
        "offsetValue": 50,
        "offsetUnit": "days",
        "anchorLabel": null,
        "ownerKey": "lead",
        "deadline": false,
        "how": null
      }
    ]
  }
];
