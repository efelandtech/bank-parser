const COMBINING_MARKS = /[̀-ͯ]/g;

function foldChar(ch: string): string {
  if (ch.length !== 1) return ch; // astral symbols (emoji) pass through unchanged
  const lower = ch.toLocaleLowerCase("tr-TR");
  const base = lower.normalize("NFD").replace(COMBINING_MARKS, "");
  const out = base === "ı" ? "i" : base;
  // Keep a 1:1 length mapping so positions in folded text match the original.
  return out.length === 1 ? out : (out[0] ?? ch);
}

/**
 * Turkish-aware lowercase without diacritics, keeping string length:
 * "İŞLEM TARİHİ" → "islem tarihi", "ISLEM TARIHI" → "islem tarihi", "Açıklama" → "aciklama".
 */
export function foldChars(s: string): string {
  let out = "";
  for (const ch of s) out += foldChar(ch);
  return out;
}

/** {@link foldChars} plus trimmed, single-spaced whitespace. Use for comparing labels. */
export function fold(s: string): string {
  return foldChars(s).replace(/\s+/g, " ").trim();
}

export function cellToString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).replace(/\s+/g, " ").trim();
}

export function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Regex source matching a folded phrase with any whitespace between its words. */
export function phrasePattern(phrase: string): string {
  return fold(phrase).split(" ").map(escapeRegExp).join("\\s+");
}

const XML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, body: string) => {
    if (body[0] === "#") {
      const code =
        body[1] === "x" || body[1] === "X"
          ? Number.parseInt(body.slice(2), 16)
          : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    }
    return XML_ENTITIES[body.toLowerCase()] ?? match;
  });
}
