import { getBank, UNKNOWN_BANK } from "../banks.js";
import {
  type ParsedStatement,
  type ParsedTransaction,
  SCHEMA_VERSION,
  type SourceDocument,
  type Statement,
  type Transaction,
} from "../types.js";
import { round2 } from "../utils/amount.js";
import { stableHash } from "../utils/hash.js";
import { fold } from "../utils/text.js";

/** Removes keys whose value is undefined, so the JSON output stays tidy. */
function compact<T extends object>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

/** Oldest first. Statements printed newest-first are reversed so same-day order is kept. */
function chronological(txs: ParsedTransaction[]): ParsedTransaction[] {
  const list = [...txs];
  const first = list[0];
  const last = list[list.length - 1];
  if (first && last && first.date > last.date) list.reverse();
  return list
    .map((tx, i) => ({ tx, i }))
    .sort((a, b) => (a.tx.date < b.tx.date ? -1 : a.tx.date > b.tx.date ? 1 : a.i - b.i))
    .map(({ tx }) => tx);
}

function checkBalances(txs: Transaction[], warnings: string[]): void {
  let checked = 0;
  let mismatched = 0;
  let mismatchedIfFlipped = 0;
  for (let i = 1; i < txs.length; i++) {
    const prev = txs[i - 1] as Transaction;
    const tx = txs[i] as Transaction;
    if (prev.balance === undefined || tx.balance === undefined) continue;
    checked++;
    if (Math.abs(round2(prev.balance + tx.amount) - tx.balance) >= 0.01) mismatched++;
    if (Math.abs(round2(prev.balance - tx.amount) - tx.balance) >= 0.01) mismatchedIfFlipped++;
  }
  if (checked === 0 || mismatched === 0) return;
  const hint =
    mismatchedIfFlipped < mismatched / 2
      ? " Amount signs look inverted; the parser may need fixing for this bank."
      : " Rows may be missing, or same-day transactions may be out of order.";
  warnings.push(
    `Running balance does not add up for ${mismatched} of ${checked} transactions.${hint}`,
  );
}

/**
 * Turns a parser's output into a {@link Statement}: fills bank, currency, ids and direction,
 * sorts transactions oldest first, derives the period and opening/closing balances, and
 * checks the running balance.
 */
export function finalizeStatement(
  parsed: ParsedStatement,
  doc: SourceDocument,
  parserId: string,
  bankId: string,
): Statement {
  const bank = getBank(bankId) ?? UNKNOWN_BANK;
  const warnings = [...(parsed.warnings ?? [])];
  const account = compact({
    type: parsed.account?.type ?? "unknown",
    iban: parsed.account?.iban,
    accountNumber: parsed.account?.accountNumber,
    cardNumberMasked: parsed.account?.cardNumberMasked,
    holderName: parsed.account?.holderName,
    currency: parsed.account?.currency ?? "TRY",
  }) as Statement["account"];

  const accountKey = account.iban ?? account.accountNumber ?? account.cardNumberMasked ?? "";
  const seen = new Map<string, number>();
  const transactions: Transaction[] = chronological(parsed.transactions).map((tx) => {
    const amount = round2(tx.amount) || 0;
    const key = [bank.id, accountKey, tx.date, amount.toFixed(2), fold(tx.description)].join("|");
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return compact({
      id: stableHash(`${key}|${n}`),
      date: tx.date,
      valueDate: tx.valueDate,
      description: tx.description,
      amount,
      currency: tx.currency ?? account.currency,
      direction: amount < 0 ? "out" : "in",
      balance: tx.balance,
      reference: tx.reference,
      category: tx.category,
      installment: tx.installment,
      raw: tx.raw,
    }) as Transaction;
  });

  if (transactions.length === 0) warnings.push("No transactions found.");
  checkBalances(transactions, warnings);

  const first = transactions[0];
  const last = transactions[transactions.length - 1];
  const balances = compact({
    opening:
      parsed.balances?.opening ??
      (first?.balance !== undefined ? round2(first.balance - first.amount) : undefined),
    closing: parsed.balances?.closing ?? last?.balance,
  });

  const creditCard =
    account.type === "credit_card" && parsed.creditCard && Object.keys(parsed.creditCard).length > 0
      ? compact(parsed.creditCard)
      : undefined;

  return compact({
    schemaVersion: SCHEMA_VERSION,
    bank: { id: bank.id, name: bank.name },
    account,
    period: compact({
      start: parsed.period?.start ?? first?.date,
      end: parsed.period?.end ?? last?.date,
    }),
    balances,
    creditCard,
    transactions,
    source: compact({ format: doc.format, parser: parserId, fileName: doc.fileName, warnings }),
  }) as Statement;
}
