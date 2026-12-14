// Timeline events (SPEC §9): 37 events, 16 of them with a Dropbox link.
// Generated once from the `DATA` object and the template block of the design prototype
// (.forge/design/web/selected/prototype/index.html, lines 337 to 620); texts are copied exactly. All data is fictional.

export type SeedEventKind =
  | "note" | "call" | "meeting" | "office_visit" | "drafting" | "opinion" | "service" | "document_received" | "filing";

export interface SeedEventFile {
  name: string;
  /** True: a Dropbox link; false: an uploaded placeholder file (wave 2, see uploads.ts). */
  dropbox: boolean;
}

export interface SeedEvent {
  key: string;
  matterKey: string;
  occurredOn: string;
  startTime: string | null;
  endTime: string | null;
  authorKey: string;
  kind: SeedEventKind;
  billable: boolean;
  note: string;
  files: readonly SeedEventFile[];
}

export const SEED_EVENTS: readonly SeedEvent[] = [
  {
    "key": "e1",
    "matterKey": "m1",
    "occurredOn": "2026-11-18",
    "startTime": "11:00",
    "endTime": "12:30",
    "authorKey": "MT",
    "kind": "meeting",
    "billable": true,
    "note": "Συνάντηση στα γραφεία του πελάτη στη Σίνδο με τον κ. Ζαφειρίου. Οι καθυστερήσεις πληρωμών της Ηπειρωτικής Διανομής ξεπερνούν τις 90 ημέρες σε 4 τιμολόγια (σύνολο €86.420). Ζητούν εκτίμηση για καταγγελία χωρίς αποζημίωση πελατείας.",
    "files": [
      {
        "name": "Καρτέλα υπολοίπων Ηπειρωτικής.xlsx",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e2",
    "matterKey": "m1",
    "occurredOn": "2026-11-24",
    "startTime": "09:00",
    "endTime": "13:00",
    "authorKey": "MT",
    "kind": "opinion",
    "billable": true,
    "note": "Γνωμοδότηση προς το Δ.Σ.: το άρθρο 14.2 της σύμβασης επιτρέπει καταγγελία για σπουδαίο λόγο. Ισχυρή βάση λόγω επανειλημμένων καθυστερήσεων· κίνδυνος αξίωσης αποζημίωσης πελατείας χαμηλός έως μέτριος.",
    "files": [
      {
        "name": "Γνωμοδότηση ΒΟΡΤΥΠ 24-11-2026.pdf",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e3",
    "matterKey": "m1",
    "occurredOn": "2026-12-01",
    "startTime": "10:00",
    "endTime": "12:30",
    "authorKey": "MT",
    "kind": "drafting",
    "billable": true,
    "note": "Σύνταξη εξώδικης καταγγελίας της σύμβασης αποκλειστικής διανομής, με προθεσμία 30 ημερών για επιστροφή των εμπορευμάτων σε παρακαταθήκη.",
    "files": [
      {
        "name": "Εξώδικο καταγγελίας v3.docx",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e4",
    "matterKey": "m1",
    "occurredOn": "2026-12-03",
    "startTime": null,
    "endTime": null,
    "authorKey": "x1",
    "kind": "service",
    "billable": false,
    "note": "Επίδοση της εξώδικης καταγγελίας στην έδρα της Ηπειρωτικής Διανομής Ο.Ε. στα Ιωάννινα. Έκθεση επίδοσης αρ. 4812Β/03-12-2026.",
    "files": [
      {
        "name": "Έκθεση επίδοσης 4812Β.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e5",
    "matterKey": "m1",
    "occurredOn": "2026-12-11",
    "startTime": "14:00",
    "endTime": "14:20",
    "authorKey": "NP",
    "kind": "document_received",
    "billable": true,
    "note": "Παραλάβαμε αντεξώδικο (επίδοση 10/12). Αμφισβητούν τον σπουδαίο λόγο και ζητούν αποζημίωση πελατείας €120.000.",
    "files": [
      {
        "name": "Αντεξώδικο Ηπειρωτικής 10-12-2026.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e6",
    "matterKey": "m1",
    "occurredOn": "2026-12-14",
    "startTime": "09:20",
    "endTime": "09:50",
    "authorKey": "MT",
    "kind": "call",
    "billable": true,
    "note": "Τηλ. με Ζαφειρίου για το αντεξώδικο. Η εταιρεία δέχεται συμβιβασμό έως 31/01 εφόσον επιστραφούν τα εμπορεύματα παρακαταθήκης. Ετοιμάζουμε σχέδιο απάντησης.",
    "files": []
  },
  {
    "key": "e7",
    "matterKey": "m2",
    "occurredOn": "2026-11-27",
    "startTime": "10:00",
    "endTime": "11:30",
    "authorKey": "ES",
    "kind": "drafting",
    "billable": true,
    "note": "Σχέδιο πρόσκλησης έκτακτης Γ.Σ. και τροποποίησης άρθρου 5 του καταστατικού (αύξηση κατά €400.000 με καταβολή μετρητών).",
    "files": [
      {
        "name": "Πρόσκληση ΓΣ.docx",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e8",
    "matterKey": "m2",
    "occurredOn": "2026-12-09",
    "startTime": "12:00",
    "endTime": "13:00",
    "authorKey": "ES",
    "kind": "meeting",
    "billable": true,
    "note": "Έκτακτη Γ.Σ. στα γραφεία της εταιρείας. Η αύξηση εγκρίθηκε παμψηφεί.",
    "files": []
  },
  {
    "key": "e9",
    "matterKey": "m2",
    "occurredOn": "2026-12-10",
    "startTime": "09:30",
    "endTime": "10:45",
    "authorKey": "TL",
    "kind": "office_visit",
    "billable": true,
    "note": "Υπηρεσία ΓΕΜΗ του Επιμελητηρίου: έλεγχος δικαιολογητικών. Λείπει βεβαίωση τράπεζας για την καταβολή του κεφαλαίου.",
    "files": []
  },
  {
    "key": "e10",
    "matterKey": "m3",
    "occurredOn": "2025-10-06",
    "startTime": "10:00",
    "endTime": "10:30",
    "authorKey": "AP",
    "kind": "document_received",
    "billable": true,
    "note": "Επιδόθηκε αγωγή του πρώην πωλητή για αποδοχές υπερημερίας και αποζημίωση απόλυσης.",
    "files": [
      {
        "name": "Αγωγή πωλητή.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e11",
    "matterKey": "m3",
    "occurredOn": "2026-03-12",
    "startTime": "09:00",
    "endTime": "11:00",
    "authorKey": "AP",
    "kind": "filing",
    "billable": true,
    "note": "Κατάθεση προτάσεων στο Μονομελές Πρωτοδικείο Θεσσαλονίκης.",
    "files": [
      {
        "name": "Προτάσεις.pdf",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e12",
    "matterKey": "m3",
    "occurredOn": "2026-06-30",
    "startTime": "12:00",
    "endTime": "13:00",
    "authorKey": "MT",
    "kind": "note",
    "billable": true,
    "note": "Εξωδικαστικός συμβιβασμός €14.500. Υπογραφή και αρχειοθέτηση φακέλου.",
    "files": [
      {
        "name": "Συμβιβασμός υπογεγραμμένος.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e13",
    "matterKey": "m4",
    "occurredOn": "2024-07-03",
    "startTime": "15:00",
    "endTime": "16:00",
    "authorKey": "MT",
    "kind": "note",
    "billable": true,
    "note": "Υπογράφηκε το τελικό κείμενο της μίσθωσης. Διάρκεια 9 έτη, αναπροσαρμογή με ΔΤΚ.",
    "files": [
      {
        "name": "Μίσθωση αποθήκης τελική.pdf",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e14",
    "matterKey": "m5",
    "occurredOn": "2026-09-22",
    "startTime": "17:00",
    "endTime": "18:00",
    "authorKey": "MT",
    "kind": "meeting",
    "billable": true,
    "note": "Πρώτη συνάντηση με τον κ. Ραφαηλίδη. Κληρονομία πατρός (θάνατος 14/07/2026), εξ αδιαθέτου. Δύο ακίνητα: μονοκατοικία στην Πολίχνη, διαμέρισμα στην Καλαμαριά.",
    "files": []
  },
  {
    "key": "e15",
    "matterKey": "m5",
    "occurredOn": "2026-10-05",
    "startTime": "09:00",
    "endTime": "10:10",
    "authorKey": "TL",
    "kind": "office_visit",
    "billable": true,
    "note": "Ειρηνοδικείο Θεσσαλονίκης: λήψη πιστοποιητικού μη δημοσίευσης διαθήκης.",
    "files": [
      {
        "name": "Πιστοποιητικό μη δημοσίευσης.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e16",
    "matterKey": "m5",
    "occurredOn": "2026-11-03",
    "startTime": "11:00",
    "endTime": "11:45",
    "authorKey": "NP",
    "kind": "drafting",
    "billable": true,
    "note": "Υποβλήθηκε η δήλωση φόρου κληρονομιάς μέσω myPROPERTY, αρ. δήλωσης 2026/88412.",
    "files": []
  },
  {
    "key": "e17",
    "matterKey": "m5",
    "occurredOn": "2026-12-11",
    "startTime": "11:40",
    "endTime": "13:00",
    "authorKey": "TL",
    "kind": "office_visit",
    "billable": true,
    "note": "Κτηματολογικό Γραφείο Θεσσαλονίκης: λήψη αποσπασμάτων κτηματολογικού διαγράμματος για τα δύο ΚΑΕΚ.",
    "files": [
      {
        "name": "Αποσπάσματα ΚΑΕΚ.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e18",
    "matterKey": "m5",
    "occurredOn": "2026-12-14",
    "startTime": "08:50",
    "endTime": "09:05",
    "authorKey": "MT",
    "kind": "call",
    "billable": true,
    "note": "Τηλ. με τη συμβολαιογράφο κ. Δαμιανίδου: η πράξη αποδοχής μπορεί να υπογραφεί 22/12, 11:00.",
    "files": []
  },
  {
    "key": "e19",
    "matterKey": "m6",
    "occurredOn": "2026-12-02",
    "startTime": null,
    "endTime": null,
    "authorKey": "x4",
    "kind": "document_received",
    "billable": false,
    "note": "Ο τοπογράφος παρέδωσε τοπογραφικό με απόκλιση 312 τ.μ. από την αρχική εγγραφή.",
    "files": [
      {
        "name": "Τοπογραφικό Λαγκαδά.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e20",
    "matterKey": "m7",
    "occurredOn": "2026-12-04",
    "startTime": "09:00",
    "endTime": "12:00",
    "authorKey": "ES",
    "kind": "filing",
    "billable": true,
    "note": "Κατάθεση προδικαστικής προσφυγής στην ΑΕΠΠ μέσω ΕΣΗΔΗΣ κατά της απόφασης αποκλεισμού.",
    "files": [
      {
        "name": "Προσφυγή ΑΕΠΠ.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e21",
    "matterKey": "m7",
    "occurredOn": "2026-12-09",
    "startTime": "16:00",
    "endTime": "16:30",
    "authorKey": "ES",
    "kind": "document_received",
    "billable": true,
    "note": "Η αναθέτουσα αρχή κοινοποίησε τις απόψεις της. Επιμένει ότι η εγγυητική επιστολή συμμετοχής ήταν ελλιπής.",
    "files": [
      {
        "name": "Απόψεις αναθέτουσας.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e22",
    "matterKey": "m8",
    "occurredOn": "2025-09-30",
    "startTime": "10:00",
    "endTime": "13:00",
    "authorKey": "ES",
    "kind": "opinion",
    "billable": true,
    "note": "Παράδοση γνωμοδότησης επί των όρων της διακήρυξης. Ο πελάτης αποφάσισε να μη συμμετάσχει.",
    "files": [
      {
        "name": "Γνωμοδότηση διακήρυξης.pdf",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e23",
    "matterKey": "m9",
    "occurredOn": "2026-11-20",
    "startTime": "10:00",
    "endTime": "12:00",
    "authorKey": "MT",
    "kind": "meeting",
    "billable": true,
    "note": "Χαρτογράφηση επεξεργασιών με την υπεύθυνη ποιότητας. Εντοπίστηκαν 3 εκτελούντες χωρίς σύμβαση.",
    "files": []
  },
  {
    "key": "e24",
    "matterKey": "m9",
    "occurredOn": "2026-12-08",
    "startTime": "14:00",
    "endTime": "16:30",
    "authorKey": "MT",
    "kind": "drafting",
    "billable": true,
    "note": "Πρώτο σχέδιο συμβάσεων εκτελούντος για το εργαστήριο αναλύσεων και τον πάροχο φιλοξενίας.",
    "files": [
      {
        "name": "DPA εργαστήριο v1.docx",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e25",
    "matterKey": "m10",
    "occurredOn": "2026-05-15",
    "startTime": "10:00",
    "endTime": "12:00",
    "authorKey": "MT",
    "kind": "opinion",
    "billable": true,
    "note": "Παρατηρήσεις επί της σύμβασης χρηματοδοτικής μίσθωσης. Ο πελάτης υπέγραψε με τις αλλαγές.",
    "files": []
  },
  {
    "key": "e26",
    "matterKey": "m11",
    "occurredOn": "2026-11-30",
    "startTime": "12:00",
    "endTime": "12:30",
    "authorKey": "NP",
    "kind": "document_received",
    "billable": true,
    "note": "Παραλαβή πράξης επιβολής προστίμου €8.000 (επιδόθηκε 27/11).",
    "files": [
      {
        "name": "Πράξη προστίμου.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e27",
    "matterKey": "m11",
    "occurredOn": "2026-12-07",
    "startTime": "15:00",
    "endTime": "17:00",
    "authorKey": "NP",
    "kind": "drafting",
    "billable": true,
    "note": "Σχέδιο ενδικοφανούς προσφυγής. Χρειάζονται τα δελτία παραλαβής ελαιοκάρπου Οκτωβρίου.",
    "files": [
      {
        "name": "Προσφυγή σχέδιο 1.docx",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e28",
    "matterKey": "m12",
    "occurredOn": "2026-12-01",
    "startTime": "10:00",
    "endTime": "12:00",
    "authorKey": "AP",
    "kind": "drafting",
    "billable": true,
    "note": "Σχέδιο κανονισμού εργασίας στάλθηκε στη διοίκηση για σχόλια.",
    "files": [
      {
        "name": "Κανονισμός εργασίας v2.docx",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e29",
    "matterKey": "m13",
    "occurredOn": "2026-12-10",
    "startTime": "18:00",
    "endTime": "19:00",
    "authorKey": "NP",
    "kind": "meeting",
    "billable": true,
    "note": "Συνάντηση με τους αγοραστές. Παραλαβή αντιγράφων τίτλων του πωλητή (συμβόλαιο 1998 και μεταγραφή).",
    "files": [
      {
        "name": "Τίτλοι πωλητή.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e30",
    "matterKey": "m14",
    "occurredOn": "2026-11-16",
    "startTime": "15:00",
    "endTime": "16:00",
    "authorKey": "MT",
    "kind": "meeting",
    "billable": true,
    "note": "Βιντεοκλήση με την Katrin Vogel: υποκατάστημα αντί θυγατρικής, εκπρόσωπος στην Ελλάδα ο κ. Αλεξίου.",
    "files": []
  },
  {
    "key": "e31",
    "matterKey": "m14",
    "occurredOn": "2026-12-05",
    "startTime": null,
    "endTime": null,
    "authorKey": "x2",
    "kind": "filing",
    "billable": false,
    "note": "Κατατέθηκαν στο ΓΕΜΗ Αθηνών τα επικυρωμένα έγγραφα με Apostille.",
    "files": [
      {
        "name": "Αποδεικτικό κατάθεσης ΓΕΜΗ.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e32",
    "matterKey": "m15",
    "occurredOn": "2026-11-25",
    "startTime": "10:00",
    "endTime": "10:20",
    "authorKey": "AP",
    "kind": "document_received",
    "billable": true,
    "note": "Εκδόθηκε η διαταγή πληρωμής αρ. 2318/2026 (Ειρηνοδικείο Θεσσαλονίκης) για €18.740.",
    "files": [
      {
        "name": "Διαταγή πληρωμής 2318-2026.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e33",
    "matterKey": "m15",
    "occurredOn": "2026-12-08",
    "startTime": null,
    "endTime": null,
    "authorKey": "x5",
    "kind": "service",
    "billable": false,
    "note": "Επίδοση αντιγράφου εκτελεστού απογράφου με επιταγή προς εκτέλεση στην οφειλέτρια.",
    "files": []
  },
  {
    "key": "e34",
    "matterKey": "m16",
    "occurredOn": "2026-12-03",
    "startTime": "16:00",
    "endTime": "17:00",
    "authorKey": "NP",
    "kind": "drafting",
    "billable": true,
    "note": "Εξώδικη όχληση προς τον μισθωτή του καταστήματος: οφειλή 4 μισθωμάτων, €6.800.",
    "files": [
      {
        "name": "Εξώδικη όχληση.docx",
        "dropbox": false
      }
    ]
  },
  {
    "key": "e35",
    "matterKey": "m16",
    "occurredOn": "2026-12-07",
    "startTime": null,
    "endTime": null,
    "authorKey": "x5",
    "kind": "service",
    "billable": false,
    "note": "Επιδόθηκε η εξώδικη όχληση στο κατάστημα, οδός Βασ. Όλγας 141.",
    "files": [
      {
        "name": "Έκθεση επίδοσης όχλησης.pdf",
        "dropbox": true
      }
    ]
  },
  {
    "key": "e36",
    "matterKey": "m17",
    "occurredOn": "2025-11-21",
    "startTime": "11:00",
    "endTime": "11:30",
    "authorKey": "MT",
    "kind": "note",
    "billable": true,
    "note": "Η διαθήκη κηρύχθηκε κυρία. Παράδοση αντιγράφων στον πελάτη και κλείσιμο φακέλου.",
    "files": []
  },
  {
    "key": "e37",
    "matterKey": "m18",
    "occurredOn": "2026-12-09",
    "startTime": "13:00",
    "endTime": "13:40",
    "authorKey": "MT",
    "kind": "document_received",
    "billable": true,
    "note": "Παραλαβή της σύμβασης προμήθειας χάλυβα και του ερωτήματος του πελάτη για αναπροσαρμογή τιμών μετά την αύξηση του κόστους.",
    "files": [
      {
        "name": "Σύμβαση προμήθειας χάλυβα.pdf",
        "dropbox": true
      }
    ]
  }
];
