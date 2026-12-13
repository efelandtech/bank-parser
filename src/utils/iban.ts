/** Removes spaces and uppercases: "tr12 0006 ..." → "TR120006...". */
export function normalizeIban(iban: string): string {
  return iban.replace(/[\s-]/g, "").toUpperCase();
}

/** Checks the ISO 13616 mod-97 checksum. Turkish IBANs must also be 26 characters. */
export function isValidIban(iban: string): boolean {
  const s = normalizeIban(iban);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(s)) return false;
  if (s.startsWith("TR") && s.length !== 26) return false;
  const rearranged = s.slice(4) + s.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    const digits = code >= 65 ? String(code - 55) : ch;
    for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
  }
  return remainder === 1;
}

/** Valid Turkish IBANs in a text, normalized, in order of appearance, without duplicates. */
export function findTurkishIbans(text: string): string[] {
  const found: string[] = [];
  for (const m of text.matchAll(/\bTR\s?\d{2}(?:\s?\d){22}\b/gi)) {
    const iban = normalizeIban(m[0]);
    if (isValidIban(iban) && !found.includes(iban)) found.push(iban);
  }
  return found;
}

/** The 5-digit EFT bank code inside a Turkish IBAN (e.g. "00062" for Garanti BBVA). */
export function bankCodeFromIban(iban: string): string | undefined {
  const s = normalizeIban(iban);
  return s.startsWith("TR") && s.length === 26 ? s.slice(4, 9) : undefined;
}

/** "TR120006200000012345678901" → "TR12 0006 2000 0001 2345 6789 01". */
export function formatIban(iban: string): string {
  return normalizeIban(iban).replace(/(.{4})(?=.)/g, "$1 ");
}
