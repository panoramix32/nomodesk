// Clients (SPEC §9). Tax numbers fail the real checksum on purpose: none can belong to a real person.
// Generated once from the `DATA` object and the template block of the design prototype
// (.forge/design/web/selected/prototype/index.html, lines 337 to 620); texts are copied exactly. All data is fictional.

export type SeedClientType = "natural" | "natural_joint" | "legal" | "foreign_legal";

export interface SeedClient {
  key: string;
  name: string;
  shortName: string;
  type: SeedClientType;
  /** Nine digits, or null (the foreign client has none). */
  taxId: string | null;
  city: string;
  contactName: string;
  phone: string;
  email: string;
  dropboxRef: string;
  clientSince: number;
}

export const SEED_CLIENTS: readonly SeedClient[] = [
  {
    "key": "c1",
    "name": "Βορειοελλαδική Τυποποίηση Τροφίμων Α.Ε.",
    "shortName": "ΒΟΡΤΥΠ",
    "type": "legal",
    "taxId": "099812473",
    "city": "Σίνδος",
    "contactName": "Αντώνης Ζαφειρίου, Οικονομικός Διευθυντής",
    "phone": "2310 795 410",
    "email": "a.zafeiriou@vortyp.example",
    "dropboxRef": "Πελάτες/ΒΟΡΤΥΠ",
    "clientSince": 2019
  },
  {
    "key": "c2",
    "name": "Κωνσταντίνος Ραφαηλίδης",
    "shortName": "Ραφαηλίδης",
    "type": "natural",
    "taxId": "051284903",
    "city": "Πολίχνη",
    "contactName": "Ο ίδιος",
    "phone": "697 412 3086",
    "email": "k.rafailidis@mail.example",
    "dropboxRef": "Πελάτες/Ραφαηλίδης Κ",
    "clientSince": 2026
  },
  {
    "key": "c3",
    "name": "ΤΕΧΝΟΔΟΜΗ ΒΟΡΕΙΟΥ Α.Τ.Ε.",
    "shortName": "Τεχνοδομή",
    "type": "legal",
    "taxId": "094517721",
    "city": "Θεσσαλονίκη",
    "contactName": "Ηλίας Κοντός, Υπεύθυνος διαγωνισμών",
    "phone": "2310 442 905",
    "email": "tenders@technodomi.example",
    "dropboxRef": "Πελάτες/Τεχνοδομή",
    "clientSince": 2021
  },
  {
    "key": "c4",
    "name": "Ιατρικό Κέντρο Καλαμαριάς Ι.Κ.Ε.",
    "shortName": "Ιατρ. Κέντρο Καλαμαριάς",
    "type": "legal",
    "taxId": "801334612",
    "city": "Καλαμαριά",
    "contactName": "Δρ Βασιλική Ορφανού, Διαχειρίστρια",
    "phone": "2310 418 220",
    "email": "admin@iatrikokalamarias.example",
    "dropboxRef": "Πελάτες/Ιατρικό Καλαμαριάς",
    "clientSince": 2023
  },
  {
    "key": "c5",
    "name": "Ελαιουργική Χαλκιδικής Α.Ε.",
    "shortName": "Ελαιουργική",
    "type": "legal",
    "taxId": "998207451",
    "city": "Πολύγυρος",
    "contactName": "Μιχάλης Σιδηρόπουλος, Πρόεδρος Δ.Σ.",
    "phone": "23710 22 418",
    "email": "info@elaiourgiki.example",
    "dropboxRef": "Πελάτες/Ελαιουργική",
    "clientSince": 2022
  },
  {
    "key": "c6",
    "name": "Χαράλαμπος και Ειρήνη Κουτσογιάννη",
    "shortName": "Κουτσογιάννη",
    "type": "natural_joint",
    "taxId": "063118450",
    "city": "Θεσσαλονίκη",
    "contactName": "Ειρήνη Κουτσογιάννη",
    "phone": "694 228 7713",
    "email": "eirini.k@mail.example",
    "dropboxRef": "Πελάτες/Κουτσογιάννη",
    "clientSince": 2026
  },
  {
    "key": "c7",
    "name": "Nordwind Logistics GmbH",
    "shortName": "Nordwind",
    "type": "foreign_legal",
    "taxId": null,
    "city": "Αμβούργο",
    "contactName": "Katrin Vogel, Head of Legal",
    "phone": "+49 40 3800 1150",
    "email": "legal@nordwind.example",
    "dropboxRef": "Πελάτες/Nordwind",
    "clientSince": 2026
  },
  {
    "key": "c8",
    "name": "ΑΡΓΩ Ξενοδοχειακή Μ.Ε.Π.Ε.",
    "shortName": "ΑΡΓΩ",
    "type": "legal",
    "taxId": "997640218",
    "city": "Νέα Καλλικράτεια",
    "contactName": "Στέφανος Αργυρίου, Διαχειριστής",
    "phone": "23990 41 200",
    "email": "office@argohotel.example",
    "dropboxRef": "Πελάτες/ΑΡΓΩ",
    "clientSince": 2020
  },
  {
    "key": "c9",
    "name": "Αναστασία Μιχαηλίδου",
    "shortName": "Μιχαηλίδου",
    "type": "natural",
    "taxId": "042990175",
    "city": "Θεσσαλονίκη",
    "contactName": "Η ίδια",
    "phone": "693 551 0402",
    "email": "a.michailidou@mail.example",
    "dropboxRef": "Πελάτες/Μιχαηλίδου Α",
    "clientSince": 2024
  },
  {
    "key": "c10",
    "name": "Ευστάθιος Τσολάκης",
    "shortName": "Τσολάκης",
    "type": "natural",
    "taxId": "038271605",
    "city": "Εύοσμος",
    "contactName": "Ο ίδιος",
    "phone": "697 300 1944",
    "email": "e.tsolakis@mail.example",
    "dropboxRef": "Πελάτες/Τσολάκης Ε",
    "clientSince": 2025
  },
  {
    "key": "c11",
    "name": "Ευρωμεταλλική Κατασκευαστική Ο.Ε.",
    "shortName": "Ευρωμεταλλική",
    "type": "legal",
    "taxId": "082245901",
    "city": "Καλοχώρι",
    "contactName": "Πέτρος Γαλανός, Διαχειριστής",
    "phone": "2310 752 118",
    "email": "p.galanos@eurometal.example",
    "dropboxRef": "Πελάτες/Ευρωμεταλλική",
    "clientSince": 2026
  }
];
