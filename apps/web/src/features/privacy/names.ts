// The typed confirmation of a client deletion. The comparison is exact (case, dots, accents and inner spaces count),
// after trimming what was typed or pasted and after Unicode NFC normalisation of both sides, the same rule the API
// applies to `confirmName`. There is no shortcut word: only the client's own name enables the deletion.

/** What is sent as `confirmName`: the typed text without surrounding white space. */
export function confirmValue(typed: string): string {
  return typed.trim();
}

/** True when the typed text names this client exactly. An empty text never matches. */
export function matchesClientName(typed: string, clientName: string): boolean {
  const value = confirmValue(typed).normalize("NFC");
  return value !== "" && value === clientName.normalize("NFC");
}
