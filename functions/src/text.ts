/** Πεζά, χωρίς τόνους και με σ αντί για ς, για αναζήτηση λέξεων-κλειδιών. */
export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function containsAny(haystack: string, needles: string[]): boolean {
  const h = normalize(haystack);
  return needles.some((n) => n && h.includes(normalize(n)));
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + '…';
}
