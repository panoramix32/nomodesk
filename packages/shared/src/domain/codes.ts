// Matter codes `Φ-<year>/<seq>` (SPEC §4.5).

const MATTER_CODE = /^Φ-(\d{4})\/(\d{3,})$/;

export function formatMatterCode(year: number, seq: number): string {
  if (!Number.isInteger(year) || year < 1000 || year > 9999) throw new RangeError(`Invalid matter year: ${year}`);
  if (!Number.isInteger(seq) || seq < 1) throw new RangeError(`Invalid matter sequence: ${seq}`);
  return `Φ-${year}/${String(seq).padStart(3, "0")}`;
}

export function parseMatterCode(code: string): { year: number; seq: number } | null {
  const match = MATTER_CODE.exec(code);
  if (!match) return null;
  return { year: Number(match[1]), seq: Number(match[2]) };
}
