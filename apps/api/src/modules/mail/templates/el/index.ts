// Greek mail templates (SPEC §6, §10). Each template renders a subject, a plain-text part and a minimal HTML part. The
// only link in a mail is the one passed in `url` (a page of PUBLIC_WEB_URL); no logo, footer link, tracking pixel or
// XML namespace adds another host. No client or matter data is ever passed to a template.

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

export interface LinkMailData {
  /** The page the recipient opens (reset or set-password page of the web app). */
  url: string;
}

/** HTML-escapes text and attribute values. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function html(paragraphs: string[], link: { url: string; label: string }, after: string[]): string {
  const p = (text: string) => `<p>${escapeHtml(text)}</p>`;
  return [
    "<!doctype html>",
    '<html lang="el">',
    '<head><meta charset="utf-8"></head>',
    '<body style="font-family: sans-serif; line-height: 1.5;">',
    ...paragraphs.map(p),
    `<p><a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a></p>`,
    ...after.map(p),
    "</body>",
    "</html>",
  ].join("\n");
}

export function resetMail(data: LinkMailData): RenderedMail {
  const intro = [
    "Γεια σας,",
    "Λάβαμε αίτημα για νέο κωδικό πρόσβασης στο Nomodesk. Ανοίξτε τον παρακάτω σύνδεσμο μέσα σε 60 λεπτά για να ορίσετε νέο κωδικό.",
  ];
  const outro = [
    "Ο σύνδεσμος ισχύει για μία μόνο χρήση.",
    "Αν δεν ζητήσατε εσείς νέο κωδικό, αγνοήστε αυτό το μήνυμα. Ο τρέχων κωδικός σας δεν αλλάζει.",
  ];
  return {
    subject: "Nomodesk: ορισμός νέου κωδικού",
    text: [...intro, data.url, ...outro].join("\n\n") + "\n",
    html: html(intro, { url: data.url, label: "Ορισμός νέου κωδικού" }, outro),
  };
}

export function inviteMail(data: LinkMailData): RenderedMail {
  const intro = [
    "Γεια σας,",
    "Σας δημιουργήθηκε λογαριασμός στο Nomodesk. Ανοίξτε τον παρακάτω σύνδεσμο μέσα σε 7 ημέρες για να ορίσετε τον κωδικό σας.",
  ];
  const outro = [
    "Ο σύνδεσμος ισχύει για μία μόνο χρήση.",
    "Αν δεν περιμένατε αυτό το μήνυμα, αγνοήστε το.",
  ];
  return {
    subject: "Πρόσκληση στο Nomodesk",
    text: [...intro, data.url, ...outro].join("\n\n") + "\n",
    html: html(intro, { url: data.url, label: "Ορισμός κωδικού" }, outro),
  };
}
