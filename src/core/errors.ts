export type BankParserErrorCode =
  "UNSUPPORTED_FORMAT" | "PASSWORD_REQUIRED" | "INVALID_PASSWORD" | "NO_PARSER" | "READ_FAILED";

export class BankParserError extends Error {
  readonly code: BankParserErrorCode;

  constructor(code: BankParserErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "BankParserError";
    this.code = code;
  }
}
