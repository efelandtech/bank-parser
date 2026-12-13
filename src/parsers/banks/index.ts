import type { StatementParser } from "../../types.js";

/**
 * Bank-specific parsers. Each one lives in its own file (e.g. `garanti.ts`) and is listed
 * here. Add one only with an anonymized fixture from a real export of that bank, so the
 * parser is tested against the layout it claims to read. See docs/adding-a-bank.md.
 */
export const BANK_PARSERS: readonly StatementParser[] = [];
