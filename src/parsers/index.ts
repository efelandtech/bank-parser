import type { StatementParser } from "../types.js";
import { BANK_PARSERS } from "./banks/index.js";
import { genericPdfParser } from "./generic/pdf-lines.js";
import { genericTableParser } from "./generic/table.js";

/** Bank-specific parsers first; the generic ones catch everything else. */
export const BUILTIN_PARSERS: readonly StatementParser[] = [
  ...BANK_PARSERS,
  genericTableParser,
  genericPdfParser,
];
