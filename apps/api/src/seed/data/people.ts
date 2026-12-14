// Staff users and external associates (SPEC §9).
// Generated once from the `DATA` object and the template block of the design prototype
// (.forge/design/web/selected/prototype/index.html, lines 337 to 620); texts are copied exactly. All data is fictional.

export interface SeedUser {
  key: string;
  fullName: string;
  initials: string;
  roleTitle: string;
  office: string;
  isAdmin: boolean;
  /** Default hourly rate in cents. */
  rateCents: number;
  email: string;
}

export interface SeedExternal {
  key: string;
  fullName: string;
  roleTitle: string;
}

export const PRACTICE_NAME = "Θεοδωρίδου & Συνεργάτες";

export const SEED_USERS: readonly SeedUser[] = [
  {
    "key": "MT",
    "fullName": "Μαρία Θεοδωρίδου",
    "initials": "ΜΘ",
    "roleTitle": "Εταίρος",
    "office": "Κέντρο",
    "isAdmin": true,
    "rateCents": 15000,
    "email": "maria@theodoridou-law.example"
  },
  {
    "key": "NP",
    "fullName": "Νίκος Παπαδάκης",
    "initials": "ΝΠ",
    "roleTitle": "Δικηγόρος",
    "office": "Κέντρο",
    "isAdmin": false,
    "rateCents": 11000,
    "email": "n.papadakis@theodoridou-law.example"
  },
  {
    "key": "ES",
    "fullName": "Ελένη Σαββίδου",
    "initials": "ΕΣ",
    "roleTitle": "Δικηγόρος",
    "office": "Καλαμαριά",
    "isAdmin": false,
    "rateCents": 11000,
    "email": "e.savvidou@theodoridou-law.example"
  },
  {
    "key": "AP",
    "fullName": "Άννα Πετρίδου",
    "initials": "ΑΠ",
    "roleTitle": "Δικηγόρος",
    "office": "Καλαμαριά",
    "isAdmin": false,
    "rateCents": 11000,
    "email": "a.petridou@theodoridou-law.example"
  },
  {
    "key": "TL",
    "fullName": "Θοδωρής Λαζαρίδης",
    "initials": "ΘΛ",
    "roleTitle": "Ασκούμενος δικηγόρος",
    "office": "Κέντρο",
    "isAdmin": false,
    "rateCents": 6000,
    "email": "t.lazaridis@theodoridou-law.example"
  },
  {
    "key": "KM",
    "fullName": "Κατερίνα Μπέη",
    "initials": "ΚΜ",
    "roleTitle": "Γραμματεία",
    "office": "Καλαμαριά",
    "isAdmin": false,
    "rateCents": 0,
    "email": "k.bei@theodoridou-law.example"
  }
];

export const SEED_EXTERNALS: readonly SeedExternal[] = [
  {
    "key": "x1",
    "fullName": "Σοφία Καραγιάννη",
    "roleTitle": "Δικαστική επιμελήτρια, Ιωάννινα"
  },
  {
    "key": "x2",
    "fullName": "Δημήτρης Αλεξίου",
    "roleTitle": "Συνεργάτης δικηγόρος, Αθήνα"
  },
  {
    "key": "x3",
    "fullName": "Χρυσούλα Δαμιανίδου",
    "roleTitle": "Συμβολαιογράφος Θεσσαλονίκης"
  },
  {
    "key": "x4",
    "fullName": "Λάμπρος Βαφειάδης",
    "roleTitle": "Τοπογράφος μηχανικός"
  },
  {
    "key": "x5",
    "fullName": "Ιωάννης Μαυρίδης",
    "roleTitle": "Δικαστικός επιμελητής Θεσσαλονίκης"
  }
];
