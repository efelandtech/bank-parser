import type { ParserContext, SourceDocument, StatementParser } from "../types.js";
import { BankParserError } from "./errors.js";

const parsers: StatementParser[] = [];

/**
 * Adds a parser. Later registrations take precedence over earlier ones with the same score,
 * so an app can override a built-in parser by registering its own.
 */
export function registerParser(parser: StatementParser): void {
  const existing = parsers.findIndex((p) => p.id === parser.id);
  if (existing >= 0) parsers.splice(existing, 1);
  parsers.unshift(parser);
}

export function listParsers(): StatementParser[] {
  return [...parsers];
}

/**
 * Picks the parser with the highest confidence. A parser written for the detected bank gets
 * a bonus, so it beats a generic parser that can read the same file.
 */
export function selectParser(doc: SourceDocument, ctx: ParserContext): StatementParser {
  const forced = ctx.options.parser;
  if (forced) {
    const p = parsers.find((x) => x.id === forced);
    if (!p) throw new BankParserError("NO_PARSER", `No parser with id "${forced}".`);
    return p;
  }

  let best: StatementParser | undefined;
  let bestScore = 0;
  for (const parser of parsers) {
    if (!parser.formats.includes(doc.format)) continue;
    let score = parser.detect(doc, ctx);
    if (score <= 0) continue;
    if (parser.bankId && parser.bankId === ctx.bankId) score += 0.5;
    if (score > bestScore) {
      best = parser;
      bestScore = score;
    }
  }
  if (!best) {
    throw new BankParserError(
      "NO_PARSER",
      `No parser recognised this ${doc.format.toUpperCase()} file. Run \`bank-parser inspect\` on it and open an issue for your bank.`,
    );
  }
  return best;
}
