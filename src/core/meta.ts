import type { AccountType, CreditCardSummary, CurrencyCode } from "../types.js";
import { AMOUNT_TOKEN, parseAmount } from "../utils/amount.js";
import { DATE_TOKEN, parseDate } from "../utils/date.js";
import { findTurkishIbans, normalizeIban } from "../utils/iban.js";
import { fold, foldChars, phrasePattern } from "../utils/text.js";

// Statement-level facts found in headers and summary boxes, e.g. "Son Ödeme Tarihi: 05.01.2027"
// (payment due date). Labels below are folded Turkish, because they must match the statement.

export const META_LABELS = {
  holderName: [
    "ad soyad",
    "adi soyadi",
    "musteri adi",
    "musteri unvani",
    "hesap sahibi",
    "kart sahibi",
    "unvan",
  ],
  accountNumber: ["hesap numarasi", "hesap no"],
  statementDate: ["hesap kesim tarihi", "ekstre kesim tarihi", "kesim tarihi", "ekstre tarihi"],
  dueDate: ["son odeme tarihi"],
  totalDue: ["donem borcu", "ekstre borcu", "toplam borc", "hesap ozeti borcu", "odenecek tutar"],
  minimumDue: ["asgari odeme tutari", "minimum odeme tutari", "asgari odeme"],
  limit: ["kart limiti", "toplam kart limiti", "kredi karti limiti", "toplam limit"],
  availableLimit: ["kullanilabilir limit", "kullanilabilir kart limiti"],
  openingBalance: [
    "devreden bakiye",
    "onceki bakiye",
    "acilis bakiyesi",
    "devir bakiyesi",
    "donem basi bakiye",
  ],
  closingBalance: ["kapanis bakiyesi", "donem sonu bakiye", "guncel bakiye", "son bakiye"],
  periodStart: ["baslangic tarihi", "donem baslangic"],
  periodEnd: ["bitis tarihi", "donem bitis"],
} as const satisfies Record<string, readonly string[]>;

export type MetaKey = keyof typeof META_LABELS;
type ValueKind = "date" | "amount" | "text" | "number";

const labelRegexCache = new Map<string, RegExp>();
function labelRegex(label: string): RegExp {
  let re = labelRegexCache.get(label);
  if (!re) {
    re = new RegExp(`(?<![a-z0-9])${phrasePattern(label)}(?![a-z0-9])`);
    labelRegexCache.set(label, re);
  }
  return re;
}

/**
 * Finds the value printed after a label on the same line. Works on raw lines; the label is
 * matched after folding, and the value is cut from the original text at the same position.
 * Longer labels are tried first so "toplam kart limiti" wins over "toplam limit".
 */
export function findLabeled(lines: string[], key: MetaKey, kind: ValueKind): string | undefined {
  const labels = [...META_LABELS[key]].sort((a, b) => b.length - a.length);
  for (const line of lines) {
    const folded = foldChars(line);
    for (const label of labels) {
      const m = labelRegex(label).exec(folded);
      if (!m) continue;
      const rest = line.slice(m.index + m[0].length);
      // The value follows the label, or a colon a few characters later: "Tutar (TL) : 12,00".
      const afterColon = /^[^:\n]{0,15}:/.exec(rest);
      const value =
        extractValue(rest.replace(/^\s*:/, ""), kind) ??
        (afterColon ? extractValue(rest.slice(afterColon[0].length), kind) : undefined);
      if (value !== undefined) return value;
    }
  }
  return undefined;
}

function extractValue(rest: string, kind: ValueKind): string | undefined {
  if (kind === "date") {
    const m = new RegExp(`^\\s*(${DATE_TOKEN}|\\d{1,2}\\s+\\p{L}+\\s+\\d{4})`, "u").exec(rest);
    return m ? parseDate(m[1] as string) : undefined;
  }
  if (kind === "amount") {
    const m = new RegExp(`^\\s*(?:TL|TRY|USD|EUR|₺)?\\s*(${AMOUNT_TOKEN})`).exec(rest);
    return m ? (m[1] as string) : undefined;
  }
  if (kind === "number") {
    // Account numbers: digits with optional spaces or dashes, e.g. "1234-5678901".
    const m = /^\s*(\d[\d -]{3,30}\d)(?!\S*[.,]\d)/.exec(
      rest.split(/\s{2,}|\t/).find(Boolean) ?? "",
    );
    return m ? (m[1] as string).trim() : undefined;
  }
  // Text runs to the next column gap (two spaces) or the end.
  const text = rest
    .trimStart()
    .split(/\s{2,}|\t/)[0]
    ?.trim();
  return text && text.length <= 80 && /\p{L}/u.test(text) ? text : undefined;
}

export interface StatementMeta {
  iban?: string;
  accountNumber?: string;
  holderName?: string;
  cardNumberMasked?: string;
  currency?: CurrencyCode;
  accountType: AccountType;
  period: { start?: string; end?: string };
  balances: { opening?: number; closing?: number };
  creditCard?: CreditCardSummary;
}

const CARD_HINTS = [
  "kredi karti",
  "kart numarasi",
  "kart no",
  "son odeme tarihi",
  "asgari odeme",
  "hesap kesim tarihi",
  "donem borcu",
];

export function detectAccountType(lines: string[]): AccountType {
  const text = fold(lines.slice(0, 80).join("\n"));
  const hits = CARD_HINTS.filter((h) => text.includes(h)).length;
  if (hits >= 2) return "credit_card";
  if (/\b(vadeli|birikim)\b/.test(text) && !/\bvadesiz\b/.test(text)) return "savings";
  if (/\b(vadesiz|hesap hareketleri|hesap ekstresi|iban)\b/.test(text)) return "checking";
  return "unknown";
}

const CURRENCY_ALIASES: Record<string, CurrencyCode> = {
  tl: "TRY",
  try: "TRY",
  ytl: "TRY",
  "₺": "TRY",
  "turk lirasi": "TRY",
  usd: "USD",
  $: "USD",
  "abd dolari": "USD",
  dolar: "USD",
  eur: "EUR",
  "€": "EUR",
  euro: "EUR",
  avro: "EUR",
  gbp: "GBP",
  "£": "GBP",
  sterlin: "GBP",
  chf: "CHF",
  xau: "XAU",
  altin: "XAU",
};

/** "TL" → "TRY", "Avro" → "EUR". Returns undefined for anything else. */
export function normalizeCurrency(value: string | undefined): CurrencyCode | undefined {
  if (!value) return undefined;
  return CURRENCY_ALIASES[fold(value)];
}

/** Finds a currency mentioned in a header such as "Tutar (TL)" or "Para Birimi: EUR". */
export function currencyIn(text: string): CurrencyCode | undefined {
  const folded = fold(text);
  const labeled = /para birimi\s*:?\s*([a-z₺$€£]+)/.exec(folded)?.[1];
  if (labeled && normalizeCurrency(labeled)) return normalizeCurrency(labeled);
  for (const m of folded.matchAll(/(?<![a-z])(tl|try|usd|eur|gbp|chf)(?![a-z])|[₺$€£]/g)) {
    const c = normalizeCurrency(m[0]);
    if (c) return c;
  }
  return undefined;
}

const MASKED_CARD = /(?<![\d*X])(?:[\d*X]{4}[\s-]?){3}\d{4}(?![\d*])/g;

export function findMaskedCard(text: string): string | undefined {
  for (const m of text.matchAll(MASKED_CARD)) {
    if (/[*X]/.test(m[0])) return m[0];
  }
  return undefined;
}

/** Reads the facts that most Turkish statements print above or below the transactions. */
export function extractMeta(lines: string[]): StatementMeta {
  const head = lines.slice(0, 80);
  const tail = lines.slice(-40);
  const both = [...head, ...tail];
  const amount = (key: MetaKey) => {
    const raw = findLabeled(both, key, "amount");
    return raw === undefined ? undefined : parseAmount(raw);
  };

  const accountType = detectAccountType(lines);
  const meta: StatementMeta = {
    accountType,
    iban: findTurkishIbans(head.join("\n"))[0],
    accountNumber: findLabeled(head, "accountNumber", "number")?.replace(/\s+/g, ""),
    holderName: findLabeled(head, "holderName", "text"),
    cardNumberMasked: findMaskedCard(head.join("\n")),
    currency: undefined,
    period: {
      start: findLabeled(head, "periodStart", "date"),
      end: findLabeled(head, "periodEnd", "date"),
    },
    balances: { opening: amount("openingBalance"), closing: amount("closingBalance") },
  };
  if (meta.iban) meta.iban = normalizeIban(meta.iban);

  if (accountType === "credit_card") {
    const card: CreditCardSummary = {
      statementDate: findLabeled(both, "statementDate", "date"),
      dueDate: findLabeled(both, "dueDate", "date"),
      totalDue: amount("totalDue"),
      minimumDue: amount("minimumDue"),
      limit: amount("limit"),
      availableLimit: amount("availableLimit"),
    };
    meta.creditCard = Object.fromEntries(
      Object.entries(card).filter(([, v]) => v !== undefined),
    ) as CreditCardSummary;
  }
  return meta;
}
