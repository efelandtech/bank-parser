// Windows-1254 (Turkish) differs from Latin-1 in 0x80–0x9F and six letters. Decoding it by
// hand keeps the library working where TextDecoder lacks legacy encodings (e.g. Hermes).
const CP1254_HIGH: Record<number, number> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9f: 0x0178,
  0xd0: 0x011e, // Ğ
  0xdd: 0x0130, // İ
  0xde: 0x015e, // Ş
  0xf0: 0x011f, // ğ
  0xfd: 0x0131, // ı
  0xfe: 0x015f, // ş
};

export function decodeWindows1254(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    const chunk = bytes.subarray(i, i + 8192);
    const codes = Array.from(chunk, (b) => CP1254_HIGH[b] ?? b);
    out += String.fromCharCode(...codes);
  }
  return out;
}

function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
  let out = "";
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const lo = bytes[i] as number;
    const hi = bytes[i + 1] as number;
    out += String.fromCharCode(littleEndian ? lo | (hi << 8) : (lo << 8) | hi);
  }
  return out;
}

/**
 * Decodes text bytes: UTF-8 (with or without BOM), UTF-16 with BOM, otherwise Windows-1254,
 * which is what most Turkish bank exports use when they are not UTF-8.
 * `hint` is a charset name found in the file itself (e.g. an HTML meta tag).
 */
export function decodeText(bytes: Uint8Array, hint?: string): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.subarray(3));
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decodeUtf16(bytes.subarray(2), true);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decodeUtf16(bytes.subarray(2), false);

  const h = hint?.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (h && ["windows1254", "cp1254", "iso88599", "latin5"].includes(h)) {
    return decodeWindows1254(bytes);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return decodeWindows1254(bytes);
  }
}
