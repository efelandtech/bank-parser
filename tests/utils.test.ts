import { describe, expect, it } from "vitest";
import { parseCsv, sniffDelimiter } from "../src/readers/csv.js";
import { decodeText } from "../src/readers/encoding.js";
import { parseAmount } from "../src/utils/amount.js";
import { parseDate } from "../src/utils/date.js";
import { bankCodeFromIban, findTurkishIbans, formatIban, isValidIban } from "../src/utils/iban.js";
import { parseInstallment } from "../src/utils/installment.js";
import { fold, foldChars } from "../src/utils/text.js";
import { encode1254, makeIban } from "./helpers/build.js";

describe("parseAmount", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["-1.234,56", -1234.56],
    ["1.234,56-", -1234.56],
    ["+50,00", 50],
    ["(1.234,56)", -1234.56],
    ["1.234,56 TL", 1234.56],
    ["₺ 99,90", 99.9],
    ["1,234.56", 1234.56],
    ["1234.56", 1234.56],
    ["1.234", 1234],
    ["1.234.567", 1234567],
    ["12,5", 12.5],
    ["0,00", 0],
    ["1 250,00", 1250],
    ["−7,25", -7.25],
  ])("%s → %d", (input, expected) => {
    expect(parseAmount(input)).toBe(expected);
  });

  it("rounds numbers to kuruş", () => {
    expect(parseAmount(0.1 + 0.2)).toBe(0.3);
    expect(parseAmount(-1234.565)).toBe(-1234.57);
  });

  it.each(["", "abc", "12,", "1.23.4", "--5", "TL"])("rejects %j", (input) => {
    expect(parseAmount(input)).toBeUndefined();
  });
});

describe("parseDate", () => {
  it.each([
    ["13.12.2026", "2026-12-13"],
    ["13/12/2026", "2026-12-13"],
    ["3-1-26", "2026-01-03"],
    ["13.12.2026 14:05", "2026-12-13"],
    ["13.12.2026 14:05:59", "2026-12-13"],
    ["2026-12-13", "2026-12-13"],
    ["13 Aralık 2026", "2026-12-13"],
    ["13 ARALIK 2026", "2026-12-13"],
    ["1 Şubat 2027", "2027-02-01"],
    ["13 ARA 2026", "2026-12-13"],
  ])("%s → %s", (input, expected) => {
    expect(parseDate(input)).toBe(expected);
  });

  it("reads Date objects as UTC", () => {
    expect(parseDate(new Date(Date.UTC(2026, 11, 13)))).toBe("2026-12-13");
  });

  it.each(["31.02.2026", "13.13.2026", "hello", "", "12/2026"])("rejects %j", (input) => {
    expect(parseDate(input)).toBeUndefined();
  });
});

describe("fold", () => {
  it("handles Turkish casing in both directions", () => {
    expect(fold("İŞLEM TARİHİ")).toBe("islem tarihi");
    expect(fold("ISLEM TARIHI")).toBe("islem tarihi");
    expect(fold("  Açıklama   Ğüşöç ")).toBe("aciklama gusoc");
  });

  it("keeps length so positions line up with the original", () => {
    const s = "Son Ödeme Tarihi: İŞ 😀";
    expect(foldChars(s)).toHaveLength(s.length);
  });
});

describe("IBAN", () => {
  const iban = makeIban("00062", "1234567890123456");

  it("validates checksums", () => {
    expect(isValidIban(iban)).toBe(true);
    expect(isValidIban(formatIban(iban))).toBe(true);
    expect(isValidIban(`${iban.slice(0, -1)}${(Number(iban.slice(-1)) + 1) % 10}`)).toBe(false);
    expect(isValidIban("TR12")).toBe(false);
  });

  it("finds IBANs in text and reads the bank code", () => {
    const found = findTurkishIbans(`IBAN: ${formatIban(iban)} / foo TR00 1234`);
    expect(found).toEqual([iban]);
    expect(bankCodeFromIban(iban)).toBe("00062");
  });
});

describe("parseInstallment", () => {
  it.each([
    ["2/6", true, { current: 2, total: 6 }],
    ["2. Taksit/6", true, { current: 2, total: 6 }],
    ["MEDIAMARKT 3/12 TAKSIT", false, { current: 3, total: 12 }],
    ["TAKSIT 1/3 ELEKTRONIK", false, { current: 1, total: 3 }],
    ["BEYAZ ESYA (4/9)", false, { current: 4, total: 9 }],
    ["2. TAKSIT (6 TAKSIT)", false, { current: 2, total: 6 }],
  ])("%s", (input, whole, expected) => {
    expect(parseInstallment(input, whole)).toEqual(expected);
  });

  it.each(["13/12 MARKET", "7/6 TAKSIT", "1/1 TAKSIT"])("ignores %j", (input) => {
    expect(parseInstallment(input)).toBeUndefined();
  });
});

describe("text decoding and CSV", () => {
  it("decodes Windows-1254 when the bytes are not UTF-8", () => {
    expect(decodeText(encode1254("Açıklama;İşlem;Şişli;Ğ"))).toBe("Açıklama;İşlem;Şişli;Ğ");
  });

  it("decodes UTF-8 with a BOM", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("Ödeme")]);
    expect(decodeText(bytes)).toBe("Ödeme");
  });

  it("prefers ; when commas are decimal separators", () => {
    expect(sniffDelimiter("Tarih;Tutar\n01.12.2026;1,50\n02.12.2026;2,75")).toBe(";");
    expect(sniffDelimiter("a,b,c\n1,2,3\n4,5,6")).toBe(",");
    expect(sniffDelimiter("a\tb\n1,5\t2,5")).toBe("\t");
  });

  it("parses quoted fields with delimiters, quotes and newlines", () => {
    const rows = parseCsv('a;"b;c";"say ""hi"""\r\n1;"two\nlines";3\n\n', ";");
    expect(rows).toEqual([
      ["a", "b;c", 'say "hi"'],
      ["1", "two\nlines", "3"],
    ]);
  });
});
