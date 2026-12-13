import type { BankInfo, SourceDocument } from "./types.js";
import { bankCodeFromIban, findTurkishIbans } from "./utils/iban.js";
import { fold, phrasePattern } from "./utils/text.js";

/**
 * Banks the detector knows. Names are the banks' official names, so they stay in Turkish.
 * Keywords are matched as whole words after Turkish folding
 * (lowercase, no diacritics), so write them that way: "is bankasi", not "İş Bankası".
 * To add a bank, append an entry and a test; see docs/adding-a-bank.md.
 */
export const BANKS: readonly BankInfo[] = [
  {
    id: "ziraat",
    name: "T.C. Ziraat Bankası",
    eftCode: "00010",
    keywords: ["ziraat bankasi", "ziraatbank", "bankkart"],
  },
  {
    id: "halkbank",
    name: "Türkiye Halk Bankası",
    eftCode: "00012",
    keywords: ["halkbank", "halk bankasi"],
  },
  {
    id: "vakifbank",
    name: "VakıfBank",
    eftCode: "00015",
    keywords: ["vakifbank", "vakiflar bankasi"],
  },
  {
    id: "teb",
    name: "Türk Ekonomi Bankası",
    eftCode: "00032",
    keywords: ["turk ekonomi bankasi", "teb"],
  },
  { id: "akbank", name: "Akbank", eftCode: "00046", keywords: ["akbank", "axess"] },
  { id: "sekerbank", name: "Şekerbank", eftCode: "00059", keywords: ["sekerbank"] },
  {
    id: "garanti",
    name: "Garanti BBVA",
    eftCode: "00062",
    keywords: ["garanti bbva", "garantibbva", "garanti bankasi"],
  },
  {
    id: "isbank",
    name: "Türkiye İş Bankası",
    eftCode: "00064",
    keywords: ["turkiye is bankasi", "is bankasi", "isbank", "maximum kart"],
  },
  {
    id: "yapikredi",
    name: "Yapı Kredi",
    eftCode: "00067",
    keywords: ["yapi kredi", "yapikredi", "worldcard"],
  },
  { id: "ing", name: "ING Türkiye", eftCode: "00099", keywords: ["ing bank", "ingbank"] },
  { id: "fibabanka", name: "Fibabanka", eftCode: "00103", keywords: ["fibabanka"] },
  {
    id: "qnb",
    name: "QNB Türkiye",
    eftCode: "00111",
    keywords: ["qnb", "finansbank", "cardfinans"],
  },
  { id: "hsbc", name: "HSBC Türkiye", eftCode: "00123", keywords: ["hsbc"] },
  { id: "denizbank", name: "DenizBank", eftCode: "00134", keywords: ["denizbank"] },
  { id: "odeabank", name: "Odeabank", eftCode: "00146", keywords: ["odeabank"] },
  { id: "albaraka", name: "Albaraka Türk", eftCode: "00203", keywords: ["albaraka"] },
  { id: "kuveytturk", name: "Kuveyt Türk", eftCode: "00205", keywords: ["kuveyt turk"] },
  { id: "turkiyefinans", name: "Türkiye Finans", eftCode: "00206", keywords: ["turkiye finans"] },
  { id: "ziraatkatilim", name: "Ziraat Katılım", eftCode: "00209", keywords: ["ziraat katilim"] },
  { id: "vakifkatilim", name: "Vakıf Katılım", eftCode: "00210", keywords: ["vakif katilim"] },
  { id: "emlakkatilim", name: "Emlak Katılım", eftCode: "00211", keywords: ["emlak katilim"] },
  { id: "enpara", name: "Enpara", keywords: ["enpara"] },
];

export const UNKNOWN_BANK = { id: "unknown", name: "Unknown" } as const;

export function getBank(id: string): BankInfo | undefined {
  return BANKS.find((b) => b.id === id);
}

export function listBanks(): BankInfo[] {
  return [...BANKS];
}

const keywordRegexes = new Map<string, RegExp>();
function keywordRegex(keyword: string): RegExp {
  let re = keywordRegexes.get(keyword);
  if (!re) {
    re = new RegExp(`(?<![a-z0-9])${phrasePattern(keyword)}(?![a-z0-9])`, "g");
    keywordRegexes.set(keyword, re);
  }
  return re;
}

/**
 * Guesses the bank from the statement header and footer: the first Turkish IBAN (whose
 * EFT code names the bank) weighs most, then bank names and card brands.
 * Transaction descriptions in the middle are ignored, since they name other banks.
 */
export function detectBank(doc: SourceDocument): BankInfo | undefined {
  const head = doc.lines.slice(0, 60);
  const tail = doc.lines.length > 80 ? doc.lines.slice(-20) : [];
  const scores = new Map<string, number>();

  const firstIban = findTurkishIbans(head.join("\n"))[0];
  const code = firstIban ? bankCodeFromIban(firstIban) : undefined;
  const ibanBank = code ? BANKS.find((b) => b.eftCode === code) : undefined;
  if (ibanBank) scores.set(ibanBank.id, 3);

  const text = fold([...head, ...tail].join("\n"));
  for (const bank of BANKS) {
    let hits = 0;
    for (const keyword of bank.keywords) hits += text.match(keywordRegex(keyword))?.length ?? 0;
    if (hits > 0) scores.set(bank.id, (scores.get(bank.id) ?? 0) + Math.min(hits, 3));
  }

  let best: string | undefined;
  let bestScore = 0;
  for (const [id, score] of scores) {
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best ? getBank(best) : undefined;
}
