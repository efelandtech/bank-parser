import { currencyIn, extractMeta, normalizeCurrency } from "../../core/meta.js";
import type {
  AccountType,
  Cell,
  ParsedStatement,
  ParsedTransaction,
  ParserContext,
  Sheet,
  SourceDocument,
  StatementParser,
} from "../../types.js";
import { parseAmount } from "../../utils/amount.js";
import { parseDate } from "../../utils/date.js";
import { parseInstallment } from "../../utils/installment.js";
import { cellToString, fold } from "../../utils/text.js";

export type ColumnRole =
  | "date"
  | "valueDate"
  | "description"
  | "amount"
  | "debit"
  | "credit"
  | "direction"
  | "balance"
  | "currency"
  | "reference"
  | "category"
  | "installment";

/**
 * Header names per role, as Turkish banks print them, folded (lowercase, no diacritics).
 * E.g. "islem tarihi" = transaction date, "aciklama" = description, "borc" = debit,
 * "alacak" = credit, "bakiye" = balance, "valor" = value date, "taksit" = installment.
 */
export const DEFAULT_ALIASES: Record<ColumnRole, string[]> = {
  date: ["tarih", "islem tarihi", "islem tar", "tarih/saat", "islem zamani", "date"],
  valueDate: ["valor", "valor tarihi", "deger tarihi", "value date"],
  description: [
    "aciklama",
    "aciklamalar",
    "islem aciklamasi",
    "hareket aciklamasi",
    "islem detayi",
    "detay",
    "islem",
    "islem adi",
    "isyeri",
    "isyeri adi",
    "description",
  ],
  amount: ["tutar", "islem tutari", "harcama tutari", "miktar", "amount"],
  debit: ["borc", "borc tutari", "cikis", "cikan tutar"],
  credit: ["alacak", "alacak tutari", "giris", "giren tutar"],
  direction: ["b/a", "ba", "borc/alacak", "(b)/(a)", "b-a"],
  balance: ["bakiye", "islem sonrasi bakiye", "kalan bakiye", "guncel bakiye", "balance"],
  currency: ["para birimi", "doviz cinsi", "doviz", "currency"],
  reference: [
    "dekont no",
    "dekont",
    "referans",
    "referans no",
    "islem no",
    "fis no",
    "fis/dekont no",
  ],
  category: ["kategori", "harcama kategorisi", "sektor"],
  installment: ["taksit", "taksit sayisi", "taksit no"],
};

export interface TableParserConfig {
  id: string;
  bankId?: string;
  /** Extra header names, merged with {@link DEFAULT_ALIASES}. Write them folded. */
  aliases?: Partial<Record<ColumnRole, string[]>>;
  /** Extra confidence check, e.g. a phrase only this bank prints. Return 0 to decline. */
  detect?: (doc: SourceDocument, ctx: ParserContext) => number;
  accountType?: AccountType;
  /**
   * How to sign a single amount column on card statements, where purchases are usually
   * printed positive. "auto" flips the sign when most amounts are positive.
   */
  cardSign?: "auto" | "flip" | "keep";
  /** How many rows to search for the header. */
  headerSearchRows?: number;
}

export interface HeaderMatch {
  sheet: Sheet;
  rowIndex: number;
  columns: Partial<Record<ColumnRole, number>>;
  headers: string[];
  score: number;
}

function headerKey(cell: Cell): string {
  return fold(cellToString(cell))
    .replace(/\([^)]*\)/g, " ") // "tutar (tl)" → "tutar"
    .replace(/[:*.]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The role a header names. With `exact` the whole header must be an alias; otherwise an
 * alias followed by more words also counts ("tutar tl"), the longest alias winning.
 */
function roleOf(
  key: string,
  aliases: Record<ColumnRole, string[]>,
  exact: boolean,
): ColumnRole | undefined {
  let best: ColumnRole | undefined;
  let bestLength = 0;
  for (const [role, names] of Object.entries(aliases) as [ColumnRole, string[]][]) {
    for (const name of names) {
      const matches = exact ? key === name : key.startsWith(`${name} `);
      if (matches && name.length > bestLength) {
        best = role;
        bestLength = name.length;
      }
    }
  }
  return best;
}

function mergeAliases(extra?: Partial<Record<ColumnRole, string[]>>) {
  const merged = { ...DEFAULT_ALIASES };
  for (const [role, names] of Object.entries(extra ?? {}) as [ColumnRole, string[]][]) {
    merged[role] = [...merged[role], ...names.map(fold)];
  }
  return merged;
}

/** Finds the row that names the transaction columns, across all sheets. */
export function findHeader(
  doc: SourceDocument,
  aliases: Record<ColumnRole, string[]> = DEFAULT_ALIASES,
  searchRows = 80,
): HeaderMatch | undefined {
  let best: HeaderMatch | undefined;
  for (const sheet of doc.sheets) {
    const limit = Math.min(sheet.rows.length, searchRows);
    for (let r = 0; r < limit; r++) {
      const row = sheet.rows[r] ?? [];
      const columns: Partial<Record<ColumnRole, number>> = {};
      const keys = row.map((cell) => (typeof cell === "string" ? headerKey(cell) : ""));
      const taken = new Set<number>();
      // Exact names first, so "İşlem Tipi" cannot take the description role from "Açıklama".
      for (const exact of [true, false]) {
        keys.forEach((key, c) => {
          if (!key || taken.has(c)) return;
          const role = roleOf(key, aliases, exact);
          if (role && columns[role] === undefined) {
            columns[role] = c;
            taken.add(c);
          }
        });
      }
      const hasAmount =
        columns.amount !== undefined ||
        (columns.debit !== undefined && columns.credit !== undefined);
      if (columns.date === undefined || !hasAmount) continue;
      const score = Object.keys(columns).length;
      if (!best || score > best.score) {
        best = { sheet, rowIndex: r, columns, headers: row.map(cellToString), score };
      }
    }
  }
  return best;
}

const DEBIT_MARKS = new Set(["b", "borc", "-", "d", "debit", "cikis", "gider"]);
const CREDIT_MARKS = new Set(["a", "alacak", "+", "c", "credit", "giris", "gelir"]);

function applyDirection(amount: number, mark: Cell | undefined): number {
  const m = fold(cellToString(mark ?? ""));
  if (DEBIT_MARKS.has(m)) return -Math.abs(amount);
  if (CREDIT_MARKS.has(m)) return Math.abs(amount);
  return amount;
}

export function parseTable(
  doc: SourceDocument,
  ctx: ParserContext,
  config: TableParserConfig,
): ParsedStatement {
  const aliases = mergeAliases(config.aliases);
  const header = findHeader(doc, aliases, config.headerSearchRows);
  if (!header) return { transactions: [], warnings: ["No transaction table header found."] };

  const { sheet, rowIndex, columns: col, headers } = header;
  const meta = extractMeta(doc.lines);
  const accountType = ctx.options.accountType ?? config.accountType ?? meta.accountType;
  const warnings: string[] = [];

  // Currency: from a header like "Tutar (TL)", then the text above the table.
  const amountHeader = headers[col.amount ?? col.debit ?? -1] ?? "";
  const aboveTable = sheet.rows.slice(0, rowIndex).map((r) => r.map(cellToString).join("  "));
  const currency = currencyIn(amountHeader) ?? currencyIn(aboveTable.join("\n")) ?? "TRY";

  const get = (row: Cell[], role: ColumnRole): Cell | undefined =>
    col[role] === undefined ? undefined : row[col[role] as number];

  const transactions: ParsedTransaction[] = [];
  let skippedWithAmount = 0;

  for (const row of sheet.rows.slice(rowIndex + 1)) {
    const date = parseDate(get(row, "date") ?? null);
    const description = cellToString(get(row, "description") ?? "");

    let amount: number | undefined;
    if (col.amount !== undefined) {
      amount = parseAmount(get(row, "amount"));
      if (amount !== undefined && col.direction !== undefined) {
        amount = applyDirection(amount, get(row, "direction"));
      }
    }
    if (amount === undefined && (col.debit !== undefined || col.credit !== undefined)) {
      const debit = parseAmount(get(row, "debit")) ?? 0;
      const credit = parseAmount(get(row, "credit")) ?? 0;
      if (debit !== 0 || credit !== 0) amount = Math.abs(credit) - Math.abs(debit);
    }

    if (!date) {
      const last = transactions[transactions.length - 1];
      // A dateless row with only text continues the previous description.
      if (last && amount === undefined && description && !row.some((c) => c instanceof Date)) {
        last.description = `${last.description} ${description}`.trim();
      } else if (amount !== undefined) {
        skippedWithAmount++;
      }
      continue;
    }
    if (amount === undefined) {
      warnings.push(`Row dated ${date} has no amount; skipped.`);
      continue;
    }

    const tx: ParsedTransaction = { date, description, amount };
    const valueDate = parseDate(get(row, "valueDate") ?? null);
    if (valueDate) tx.valueDate = valueDate;
    const balance = parseAmount(get(row, "balance"));
    if (balance !== undefined) tx.balance = balance;
    const txCurrency = normalizeCurrency(cellToString(get(row, "currency") ?? ""));
    if (txCurrency) tx.currency = txCurrency;
    const reference = cellToString(get(row, "reference") ?? "");
    if (reference) tx.reference = reference;
    const category = cellToString(get(row, "category") ?? "");
    if (category) tx.category = category;
    const installment =
      (col.installment !== undefined
        ? parseInstallment(cellToString(get(row, "installment") ?? ""), true)
        : undefined) ?? parseInstallment(description);
    if (installment) tx.installment = installment;
    if (ctx.options.includeRaw) {
      tx.raw = Object.fromEntries(
        headers.map((h, i) => [h || `column${i + 1}`, cellToString(row[i] ?? "")]),
      );
    }
    transactions.push(tx);
  }

  if (skippedWithAmount > 0) {
    warnings.push(`${skippedWithAmount} row(s) with an amount but no date were skipped (totals?).`);
  }

  // Card statements print purchases as positive; the output wants spending negative.
  const singleColumn = col.amount !== undefined && col.direction === undefined;
  if (accountType === "credit_card" && singleColumn) {
    const mode = config.cardSign ?? "auto";
    const positives = transactions.filter((t) => t.amount > 0).length;
    const flip = mode === "flip" || (mode === "auto" && positives > transactions.length / 2);
    if (flip) for (const t of transactions) t.amount = -t.amount || 0;
  }

  return {
    account: {
      type: accountType,
      iban: meta.iban,
      accountNumber: meta.accountNumber,
      cardNumberMasked: meta.cardNumberMasked,
      holderName: meta.holderName,
      currency,
    },
    period: meta.period,
    balances: meta.balances,
    creditCard: meta.creditCard,
    transactions,
    warnings,
  };
}

/** Builds a table parser. Bank-specific table parsers are usually just a config. */
export function createTableParser(config: TableParserConfig): StatementParser {
  const aliases = mergeAliases(config.aliases);
  return {
    id: config.id,
    bankId: config.bankId,
    formats: ["csv", "xlsx", "html"],
    detect(doc, ctx) {
      if (config.bankId && config.bankId !== ctx.bankId) return 0;
      const header = findHeader(doc, aliases, config.headerSearchRows);
      if (!header) return 0;
      const base = 0.4 + Math.min(header.score, 6) * 0.05;
      if (!config.detect) return base;
      const extra = config.detect(doc, ctx);
      return extra > 0 ? Math.max(base, extra) : 0;
    },
    parse(doc, ctx) {
      return parseTable(doc, ctx, config);
    },
  };
}

/** Reads any CSV, Excel or HTML statement whose columns have recognisable headers. */
export const genericTableParser = createTableParser({ id: "generic-table" });
