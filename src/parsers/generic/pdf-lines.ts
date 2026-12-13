import { currencyIn, extractMeta } from "../../core/meta.js";
import type {
  AccountType,
  ParsedStatement,
  ParsedTransaction,
  ParserContext,
  SourceDocument,
  StatementParser,
} from "../../types.js";
import { AMOUNT_TOKEN, parseAmount, round2 } from "../../utils/amount.js";
import { DATE_TOKEN, parseDate } from "../../utils/date.js";
import { parseInstallment } from "../../utils/installment.js";
import { fold } from "../../utils/text.js";

/**
 * A transaction line: a date, maybe a value date and a time, a description, then one to three
 * amounts at the end of the line (amount, and possibly points or a running balance).
 */
export const TRANSACTION_LINE = new RegExp(
  String.raw`^(${DATE_TOKEN})(?:\s+(${DATE_TOKEN}))?(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?\s+(.+?)\s+(${AMOUNT_TOKEN})(?:\s+(${AMOUNT_TOKEN}))?(?:\s+(${AMOUNT_TOKEN}))?\s*$`,
);

/** Carried-over balance lines: their last amount is the opening balance. */
const OPENING_BALANCE = [/^devreden/, /^devir/, /^onceki bakiye/, /^acilis bakiyesi/];

/** Lines that look like transactions but are carried-over balances or totals. */
const NOT_TRANSACTIONS = [
  /^devreden/,
  /^devir/,
  /^onceki (donem|ekstre|bakiye)/,
  /^toplam/,
  /^ara toplam/,
  /^donem (borcu|ici)/,
  /^acilis bakiyesi/,
  /^kapanis bakiyesi/,
];

export interface PdfLineParserConfig {
  id: string;
  bankId?: string;
  detect?: (doc: SourceDocument, ctx: ParserContext) => number;
  accountType?: AccountType;
  /** See TableParserConfig.cardSign. */
  cardSign?: "auto" | "flip" | "keep";
  /** Which trailing amount is the running balance on account statements. Default: the last. */
  balanceColumn?: "last" | "none";
}

export function parsePdfLines(
  doc: SourceDocument,
  ctx: ParserContext,
  config: PdfLineParserConfig,
): ParsedStatement {
  const meta = extractMeta(doc.lines);
  const accountType = ctx.options.accountType ?? config.accountType ?? meta.accountType;
  const isCard = accountType === "credit_card";
  const warnings: string[] = [];
  const transactions: ParsedTransaction[] = [];
  let carriedOver: number | undefined;

  for (const line of doc.lines) {
    const m = TRANSACTION_LINE.exec(line.trim());
    if (!m) continue;
    const date = parseDate(m[1] as string);
    if (!date) continue;
    const description = (m[3] as string).replace(/\s+/g, " ").trim();
    const folded = fold(description);
    const amounts = [m[4], m[5], m[6]]
      .filter((a): a is string => a !== undefined)
      .map((a) => parseAmount(a) as number);
    if (NOT_TRANSACTIONS.some((re) => re.test(folded))) {
      if (carriedOver === undefined && OPENING_BALANCE.some((re) => re.test(folded))) {
        carriedOver = amounts[amounts.length - 1];
      }
      continue;
    }
    const tx: ParsedTransaction = { date, description, amount: amounts[0] as number };
    const valueDate = m[2] ? parseDate(m[2]) : undefined;
    if (valueDate) tx.valueDate = valueDate;
    // On card statements extra amounts are usually reward points, not balances.
    if (!isCard && config.balanceColumn !== "none" && amounts.length >= 2) {
      tx.balance = amounts[amounts.length - 1];
    }
    const installment = parseInstallment(description);
    if (installment) tx.installment = installment;
    if (ctx.options.includeRaw) tx.raw = { line };
    transactions.push(tx);
  }

  if (isCard) {
    const mode = config.cardSign ?? "auto";
    const positives = transactions.filter((t) => t.amount > 0).length;
    if (mode === "flip" || (mode === "auto" && positives > transactions.length / 2)) {
      for (const t of transactions) t.amount = -t.amount || 0;
    }
  } else if (repairSignsFromBalance(transactions, carriedOver)) {
    warnings.push("Amounts had no sign; signs were inferred from the running balance.");
  }

  return {
    account: {
      type: accountType,
      iban: meta.iban,
      accountNumber: meta.accountNumber,
      cardNumberMasked: meta.cardNumberMasked,
      holderName: meta.holderName,
      currency: currencyIn(doc.lines.slice(0, 60).join("\n")) ?? "TRY",
    },
    period: meta.period,
    balances: {
      opening: meta.balances.opening ?? (isCard ? undefined : carriedOver),
      closing: meta.balances.closing,
    },
    creditCard: meta.creditCard,
    transactions,
    warnings,
  };
}

/**
 * PDFs often print debit and credit in separate columns without a sign, and the text layer
 * loses which column a number was in. When every amount is positive and a running balance is
 * present, the balance change tells the sign. The first transaction is compared with
 * `openingBalance` (e.g. a "Devreden Bakiye" line) when there is one.
 * Returns true if any sign was changed.
 */
export function repairSignsFromBalance(txs: ParsedTransaction[], openingBalance?: number): boolean {
  if (txs.length === 0 || txs.some((t) => t.amount < 0)) return false;
  if (txs.some((t) => t.balance === undefined)) return false;
  const first = txs[0] as ParsedTransaction;
  const last = txs[txs.length - 1] as ParsedTransaction;
  const descending = first.date > last.date;
  let changed = false;
  for (let i = 0; i < txs.length; i++) {
    const tx = txs[i] as ParsedTransaction;
    // The row printed just before this one in time.
    const prevBalance = txs[descending ? i + 1 : i - 1]?.balance ?? openingBalance;
    if (prevBalance === undefined) continue;
    const delta = round2((tx.balance as number) - prevBalance);
    if (Math.abs(Math.abs(delta) - Math.abs(tx.amount)) < 0.005 && delta < 0) {
      tx.amount = -Math.abs(tx.amount);
      changed = true;
    }
  }
  return changed;
}

export function createPdfLineParser(config: PdfLineParserConfig): StatementParser {
  return {
    id: config.id,
    bankId: config.bankId,
    formats: ["pdf"],
    detect(doc, ctx) {
      if (config.bankId && config.bankId !== ctx.bankId) return 0;
      const count = doc.lines.filter((l) => TRANSACTION_LINE.test(l.trim())).length;
      if (count === 0) return 0;
      const base = 0.3 + Math.min(count, 30) / 100;
      if (!config.detect) return base;
      const extra = config.detect(doc, ctx);
      return extra > 0 ? Math.max(base, extra) : 0;
    },
    parse(doc, ctx) {
      return parsePdfLines(doc, ctx, config);
    },
  };
}

/** Reads text PDFs where each transaction is one line starting with a date. */
export const genericPdfParser = createPdfLineParser({ id: "generic-pdf" });
