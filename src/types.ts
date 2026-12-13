/** Version of the output format. Bumped on breaking changes to {@link Statement}. */
export const SCHEMA_VERSION = "1.0" as const;

export type SourceFormat = "csv" | "xlsx" | "html" | "pdf";

export type AccountType = "checking" | "savings" | "credit_card" | "unknown";

/** ISO 4217 code, e.g. "TRY", "USD", "EUR". */
export type CurrencyCode = string;

/** A single cell read from a CSV, HTML or Excel file. Dates come from typed Excel cells. */
export type Cell = string | number | boolean | Date | null;

export interface Installment {
  current: number;
  total: number;
}

export interface Transaction {
  /**
   * Deterministic id derived from the account, date, amount, description and the
   * position among identical rows. Parsing the same statement twice gives the same ids,
   * so apps can use it to skip duplicates on re-import.
   */
  id: string;
  /** Transaction date, `YYYY-MM-DD`. */
  date: string;
  /** Value date (Turkish: valör), `YYYY-MM-DD`, when the statement has one. */
  valueDate?: string;
  description: string;
  /**
   * Signed amount from the account holder's point of view:
   * negative = money out (spending, transfer out, fee), positive = money in.
   * This holds for credit cards too: a purchase is negative, a payment is positive.
   */
  amount: number;
  currency: CurrencyCode;
  direction: "in" | "out";
  /** Running balance after this transaction, when the statement has one. */
  balance?: number;
  reference?: string;
  category?: string;
  installment?: Installment;
  /** Original row, keyed by column header. Only with `includeRaw: true`. */
  raw?: Record<string, string>;
}

export interface CreditCardSummary {
  statementDate?: string;
  dueDate?: string;
  totalDue?: number;
  minimumDue?: number;
  limit?: number;
  availableLimit?: number;
}

export interface Statement {
  schemaVersion: typeof SCHEMA_VERSION;
  bank: {
    /** Stable id from the bank list, e.g. "garanti", or "unknown". */
    id: string;
    name: string;
  };
  account: {
    type: AccountType;
    iban?: string;
    accountNumber?: string;
    /** Masked card number as printed, e.g. "5528 79** **** 1234". */
    cardNumberMasked?: string;
    holderName?: string;
    currency: CurrencyCode;
  };
  period: {
    start?: string;
    end?: string;
  };
  balances: {
    opening?: number;
    closing?: number;
  };
  creditCard?: CreditCardSummary;
  /** Sorted by date, oldest first. */
  transactions: Transaction[];
  source: {
    format: SourceFormat;
    /** Id of the parser that produced this statement. */
    parser: string;
    fileName?: string;
    /** Non-fatal problems: skipped rows, balance mismatches, guesses. */
    warnings: string[];
  };
}

/** A sheet of rows, as read from CSV, HTML or Excel. */
export interface Sheet {
  name: string;
  rows: Cell[][];
}

/** The format-independent view of an input file that parsers work on. */
export interface SourceDocument {
  format: SourceFormat;
  fileName?: string;
  /** Tabular content. Empty for PDF. */
  sheets: Sheet[];
  /** Text lines. For PDF, one per visual line; for tables, cells joined with two spaces. */
  lines: string[];
}

export interface ParseOptions {
  /** Original file name; helps format detection and is copied to `source.fileName`. */
  fileName?: string;
  /** Skip format detection. */
  format?: SourceFormat;
  /** Skip bank detection, e.g. "garanti". See `listBanks()`. */
  bank?: string;
  /** Force a specific parser by id. See `listParsers()`. */
  parser?: string;
  /** Override account type detection. Affects the sign of single-column amounts. */
  accountType?: AccountType;
  /** Password for encrypted PDFs. */
  password?: string;
  /** Attach each transaction's source row as `raw`. */
  includeRaw?: boolean;
}

/** What a parser returns. `finalizeStatement` fills ids, order, period and balances. */
export interface ParsedStatement {
  account?: Partial<Statement["account"]>;
  period?: Statement["period"];
  balances?: Statement["balances"];
  creditCard?: CreditCardSummary;
  transactions: ParsedTransaction[];
  warnings?: string[];
}

/** A transaction before ids and direction are filled; currency defaults to the account's. */
export type ParsedTransaction = Omit<Transaction, "id" | "direction" | "currency"> & {
  currency?: CurrencyCode;
};

export interface ParserContext {
  options: ParseOptions;
  /** Bank detected or given in options; "unknown" when neither. */
  bankId: string;
}

/**
 * A parser turns a {@link SourceDocument} into transactions. Generic parsers handle any
 * bank; bank-specific parsers set `bankId` and win when that bank is detected.
 */
export interface StatementParser {
  id: string;
  bankId?: string;
  formats: SourceFormat[];
  /** Confidence from 0 (cannot parse) to 1 (certain). */
  detect(doc: SourceDocument, ctx: ParserContext): number;
  parse(doc: SourceDocument, ctx: ParserContext): ParsedStatement;
}

export interface BankInfo {
  id: string;
  name: string;
  /** 5-digit EFT code, found at positions 5–9 of a Turkish IBAN. */
  eftCode?: string;
  /** Phrases that identify the bank in statement headers. Matched after Turkish folding. */
  keywords: string[];
}
