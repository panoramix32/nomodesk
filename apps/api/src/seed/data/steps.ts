// Steps (SPEC §9): 33 steps, 30 open and 3 done, in their chains.
// Generated once from the `DATA` object and the template block of the design prototype
// (.forge/design/web/selected/prototype/index.html, lines 337 to 620); texts are copied exactly. All data is fictional.

export interface SeedStep {
  key: string;
  matterKey: string;
  title: string;
  ownerKey: string;
  dueOn: string;
  deadline: boolean;
  done: boolean;
  /** The chain the step belongs to (name, 1-based position); null for a standalone step. */
  chain: { name: string; position: number } | null;
  how: string | null;
}

export const SEED_STEPS: readonly SeedStep[] = [
  {
    "key": "a1",
    "matterKey": "m1",
    "title": "Σχέδιο απάντησης στο αντεξώδικο",
    "ownerKey": "NP",
    "dueOn": "2026-12-16",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Απάντηση και διαπραγμάτευση",
      "position": 1
    },
    "how": "Αντίκρουση της αξίωσης αποζημίωσης πελατείας: διάρκεια σχέσης κάτω από 3 έτη, ρήτρα 14.2."
  },
  {
    "key": "a2",
    "matterKey": "m1",
    "title": "Πρόταση συμβιβασμού — αποστολή στον πελάτη για έγκριση",
    "ownerKey": "MT",
    "dueOn": "2026-12-18",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Απάντηση και διαπραγμάτευση",
      "position": 2
    },
    "how": null
  },
  {
    "key": "a3",
    "matterKey": "m1",
    "title": "Συνάντηση με τον πληρεξούσιο της Ηπειρωτικής Διανομής",
    "ownerKey": "MT",
    "dueOn": "2027-01-12",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Απάντηση και διαπραγμάτευση",
      "position": 3
    },
    "how": null
  },
  {
    "key": "a4",
    "matterKey": "m1",
    "title": "Συγκέντρωση ανεξόφλητων τιμολογίων 2026 από το λογιστήριο του πελάτη",
    "ownerKey": "TL",
    "dueOn": "2026-12-11",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a5",
    "matterKey": "m2",
    "title": "Λήψη βεβαίωσης τράπεζας για την καταβολή του κεφαλαίου",
    "ownerKey": "KM",
    "dueOn": "2026-12-14",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Αύξηση μετοχικού κεφαλαίου Α.Ε.",
      "position": 3
    },
    "how": null
  },
  {
    "key": "a6",
    "matterKey": "m2",
    "title": "Υποβολή τροποποίησης καταστατικού στο ΓΕΜΗ",
    "ownerKey": "ES",
    "dueOn": "2026-12-17",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Αύξηση μετοχικού κεφαλαίου Α.Ε.",
      "position": 4
    },
    "how": null
  },
  {
    "key": "a7",
    "matterKey": "m2",
    "title": "Καταχώριση της τροποποίησης στο ΓΕΜΗ (20 ημέρες από τη Γ.Σ.)",
    "ownerKey": "ES",
    "dueOn": "2026-12-29",
    "deadline": true,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a8",
    "matterKey": "m5",
    "title": "Ενημέρωση πελάτη για την υπογραφή της πράξης αποδοχής (22/12)",
    "ownerKey": "MT",
    "dueOn": "2026-12-14",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Αποδοχή κληρονομιάς",
      "position": 4
    },
    "how": null
  },
  {
    "key": "a9",
    "matterKey": "m5",
    "title": "Υπογραφή πράξης αποδοχής στη συμβολαιογράφο Δαμιανίδου",
    "ownerKey": "MT",
    "dueOn": "2026-12-22",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Αποδοχή κληρονομιάς",
      "position": 5
    },
    "how": null
  },
  {
    "key": "a10",
    "matterKey": "m5",
    "title": "Καταχώριση της πράξης αποδοχής στο Κτηματολόγιο",
    "ownerKey": "TL",
    "dueOn": "2027-01-15",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Αποδοχή κληρονομιάς",
      "position": 6
    },
    "how": null
  },
  {
    "key": "a11",
    "matterKey": "m6",
    "title": "Αίτηση για πιστοποιητικό κτηματολογικών εγγραφών",
    "ownerKey": "TL",
    "dueOn": "2026-12-14",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a12",
    "matterKey": "m6",
    "title": "Σύνταξη αίτησης διόρθωσης αρχικής εγγραφής",
    "ownerKey": "NP",
    "dueOn": "2026-12-21",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a13",
    "matterKey": "m7",
    "title": "Αποστολή σχεδίου υπομνήματος στον πελάτη για σχόλια",
    "ownerKey": "ES",
    "dueOn": "2026-12-12",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a14",
    "matterKey": "m7",
    "title": "Κατάθεση υπομνήματος στην ΑΕΠΠ",
    "ownerKey": "ES",
    "dueOn": "2026-12-16",
    "deadline": true,
    "done": false,
    "chain": {
      "name": "Προδικαστική προσφυγή (ΑΕΠΠ)",
      "position": 3
    },
    "how": null
  },
  {
    "key": "a15",
    "matterKey": "m7",
    "title": "Εξέταση της προσφυγής από το κλιμάκιο",
    "ownerKey": "ES",
    "dueOn": "2026-12-22",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Προδικαστική προσφυγή (ΑΕΠΠ)",
      "position": 4
    },
    "how": null
  },
  {
    "key": "a16",
    "matterKey": "m9",
    "title": "Τελικό σχέδιο σύμβασης εκτελούντος — εργαστήριο αναλύσεων",
    "ownerKey": "MT",
    "dueOn": "2026-12-14",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a17",
    "matterKey": "m9",
    "title": "Πολιτική διατήρησης ιατρικών φακέλων — σχέδιο",
    "ownerKey": "AP",
    "dueOn": "2026-12-19",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a18",
    "matterKey": "m11",
    "title": "Άσκηση ενδικοφανούς προσφυγής",
    "ownerKey": "NP",
    "dueOn": "2026-12-17",
    "deadline": true,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a19",
    "matterKey": "m11",
    "title": "Συλλογή δελτίων παραλαβής ελαιοκάρπου Οκτωβρίου",
    "ownerKey": "KM",
    "dueOn": "2026-12-15",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a20",
    "matterKey": "m12",
    "title": "Σχόλια διοίκησης στον κανονισμό εργασίας — υπενθύμιση",
    "ownerKey": "AP",
    "dueOn": "2026-12-18",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a21",
    "matterKey": "m13",
    "title": "Έρευνα τίτλων στο Κτηματολογικό Γραφείο Θεσσαλονίκης (αρχείο πρώην Υποθηκοφυλακείου)",
    "ownerKey": "NP",
    "dueOn": "2026-12-14",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Έλεγχος τίτλων ακινήτου",
      "position": 2
    },
    "how": "Έλεγχος μεταγραφών από 1998 και μετά· βάρη και κατασχέσεις στο όνομα του πωλητή."
  },
  {
    "key": "a22",
    "matterKey": "m13",
    "title": "Πιστοποιητικό βαρών και διεκδικήσεων",
    "ownerKey": "TL",
    "dueOn": "2026-12-16",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Έλεγχος τίτλων ακινήτου",
      "position": 3
    },
    "how": null
  },
  {
    "key": "a23",
    "matterKey": "m13",
    "title": "Γνωμάτευση τίτλων προς τους αγοραστές",
    "ownerKey": "NP",
    "dueOn": "2026-12-19",
    "deadline": false,
    "done": false,
    "chain": {
      "name": "Έλεγχος τίτλων ακινήτου",
      "position": 4
    },
    "how": null
  },
  {
    "key": "a24",
    "matterKey": "m14",
    "title": "Έλεγχος επίσημης μετάφρασης καταστατικού",
    "ownerKey": "MT",
    "dueOn": "2026-12-15",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a25",
    "matterKey": "m14",
    "title": "Παρακολούθηση αριθμού ΓΕΜΗ και ΑΦΜ υποκαταστήματος",
    "ownerKey": "KM",
    "dueOn": "2026-12-21",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a26",
    "matterKey": "m15",
    "title": "Παραλαβή έκθεσης επίδοσης επιταγής από τον δικαστικό επιμελητή",
    "ownerKey": "KM",
    "dueOn": "2026-12-14",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a27",
    "matterKey": "m15",
    "title": "Τέλος περιόδου ανακοπής κατά της διαταγής πληρωμής",
    "ownerKey": "AP",
    "dueOn": "2026-12-23",
    "deadline": true,
    "done": false,
    "chain": {
      "name": "Διαταγή πληρωμής και εκτέλεση",
      "position": 4
    },
    "how": null
  },
  {
    "key": "a28",
    "matterKey": "m16",
    "title": "Τηλεφωνική επικοινωνία με τον μισθωτή — πρόταση διακανονισμού",
    "ownerKey": "NP",
    "dueOn": "2026-12-17",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a29",
    "matterKey": "m18",
    "title": "Σημείωμα νομολογίας για το άρθρο 388 ΑΚ (απρόοπτη μεταβολή συνθηκών)",
    "ownerKey": "TL",
    "dueOn": "2026-12-15",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a30",
    "matterKey": "m18",
    "title": "Γνωμοδότηση για ρήτρα αναπροσαρμογής τιμών",
    "ownerKey": "MT",
    "dueOn": "2026-12-21",
    "deadline": false,
    "done": false,
    "chain": null,
    "how": null
  },
  {
    "key": "a31",
    "matterKey": "m5",
    "title": "Πιστοποιητικά θανάτου και πλησιεστέρων συγγενών",
    "ownerKey": "TL",
    "dueOn": "2026-09-30",
    "deadline": false,
    "done": true,
    "chain": {
      "name": "Αποδοχή κληρονομιάς",
      "position": 1
    },
    "how": null
  },
  {
    "key": "a32",
    "matterKey": "m5",
    "title": "Πιστοποιητικό μη δημοσίευσης διαθήκης",
    "ownerKey": "TL",
    "dueOn": "2026-10-05",
    "deadline": false,
    "done": true,
    "chain": {
      "name": "Αποδοχή κληρονομιάς",
      "position": 2
    },
    "how": null
  },
  {
    "key": "a33",
    "matterKey": "m5",
    "title": "Δήλωση φόρου κληρονομιάς (myPROPERTY)",
    "ownerKey": "NP",
    "dueOn": "2026-11-03",
    "deadline": false,
    "done": true,
    "chain": {
      "name": "Αποδοχή κληρονομιάς",
      "position": 3
    },
    "how": null
  }
];
