import { detectBank } from "./banks.js";
import { BankParserError } from "./core/errors.js";
import { finalizeStatement } from "./core/finalize.js";
import { registerParser, selectParser } from "./core/registry.js";
import { BUILTIN_PARSERS } from "./parsers/index.js";
import { detectFormat, readDocument } from "./readers/index.js";
import type { ParseOptions, ParserContext, SourceDocument, Statement } from "./types.js";

for (const parser of [...BUILTIN_PARSERS].reverse()) registerParser(parser);

export type Input = Uint8Array | ArrayBuffer | string;

function toBytes(input: Input): Uint8Array {
  if (typeof input === "string") return new TextEncoder().encode(input);
  if (input instanceof Uint8Array) return input;
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  throw new BankParserError("READ_FAILED", "Input must be a Uint8Array, ArrayBuffer or string.");
}

export interface ReadOptions extends ParseOptions {
  /** A pdf.js module to use instead of importing `pdfjs-dist`. */
  pdfjs?: unknown;
}

/**
 * Reads a file into the format-independent {@link SourceDocument} parsers work on, without
 * parsing transactions. Useful for writing a new parser: `bank-parser inspect` prints this.
 */
export async function readStatementFile(
  input: Input,
  options: ReadOptions = {},
): Promise<SourceDocument> {
  const bytes = toBytes(input);
  const format = options.format ?? detectFormat(bytes, options.fileName);
  return readDocument(bytes, format, options.fileName, {
    password: options.password,
    pdfjs: options.pdfjs,
  });
}

/**
 * Parses a bank statement (CSV, Excel .xlsx, HTML ".xls" or PDF) into a {@link Statement}.
 *
 * ```ts
 * import { readFile } from "node:fs/promises";
 * import { parseStatement } from "bank-parser";
 *
 * const statement = await parseStatement(await readFile("ekstre.xlsx"), { fileName: "ekstre.xlsx" });
 * ```
 */
export async function parseStatement(input: Input, options: ReadOptions = {}): Promise<Statement> {
  const doc = await readStatementFile(input, options);
  return parseDocument(doc, options);
}

/** Parses a document already read with {@link readStatementFile}. */
export function parseDocument(doc: SourceDocument, options: ParseOptions = {}): Statement {
  const bankId = options.bank ?? detectBank(doc)?.id ?? "unknown";
  const ctx: ParserContext = { options, bankId };
  const parser = selectParser(doc, ctx);
  const parsed = parser.parse(doc, ctx);
  return finalizeStatement(parsed, doc, parser.id, bankId);
}

export { BANKS, detectBank, getBank, listBanks } from "./banks.js";
export { BankParserError, type BankParserErrorCode } from "./core/errors.js";
export { finalizeStatement } from "./core/finalize.js";
export { extractMeta, findLabeled } from "./core/meta.js";
export { listParsers, registerParser } from "./core/registry.js";
export {
  createPdfLineParser,
  genericPdfParser,
  type PdfLineParserConfig,
  TRANSACTION_LINE,
} from "./parsers/generic/pdf-lines.js";
export {
  type ColumnRole,
  createTableParser,
  DEFAULT_ALIASES,
  findHeader,
  genericTableParser,
  type TableParserConfig,
} from "./parsers/generic/table.js";
export { detectFormat } from "./readers/index.js";
export * from "./types.js";
export { parseAmount, round2 } from "./utils/amount.js";
export { parseDate } from "./utils/date.js";
export { formatIban, isValidIban, normalizeIban } from "./utils/iban.js";
export { parseInstallment } from "./utils/installment.js";
export { fold } from "./utils/text.js";
