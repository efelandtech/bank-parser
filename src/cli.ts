#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import {
  type AccountType,
  BankParserError,
  detectBank,
  findHeader,
  listBanks,
  listParsers,
  type ParseOptions,
  parseDocument,
  readStatementFile,
  type SourceFormat,
} from "./index.js";

const HELP = `bank-parser — converts Turkish bank statements into a common JSON format.

Usage:
  bank-parser <file...> [options]   Parse statements and print JSON
  bank-parser inspect <file>        Show how a file is read (for writing parsers)
  bank-parser banks                 List known banks

Options:
  -b, --bank <id>            Skip bank detection (e.g. garanti, isbank)
  -f, --format <format>      csv | xlsx | html | pdf
  -p, --parser <id>          Force a specific parser
  -t, --account-type <type>  checking | savings | credit_card
      --password <password>  For encrypted PDFs. Prefer the BANK_PARSER_PASSWORD
                             environment variable, which stays out of shell history.
      --raw                  Attach the source row to each transaction
      --compact              JSON without indentation
  -o, --output <file>        Write to a file instead of stdout
  -h, --help
  -v, --version
`;

const require = createRequire(import.meta.url);

function fail(message: string, code = 1): never {
  process.stderr.write(`bank-parser: ${message}\n`);
  process.exit(code);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      bank: { type: "string", short: "b" },
      format: { type: "string", short: "f" },
      parser: { type: "string", short: "p" },
      "account-type": { type: "string", short: "t" },
      password: { type: "string" },
      raw: { type: "boolean" },
      compact: { type: "boolean" },
      output: { type: "string", short: "o" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });

  if (values.version) {
    const pkg = require("../package.json") as { version: string };
    process.stdout.write(`${pkg.version}\n`);
    return;
  }
  if (values.help || positionals.length === 0) {
    process.stdout.write(HELP);
    return;
  }

  const format = values.format as SourceFormat | undefined;
  if (format && !["csv", "xlsx", "html", "pdf"].includes(format)) {
    fail(`unknown format "${format}"`);
  }
  const options: ParseOptions & { password?: string } = {
    bank: values.bank,
    format,
    parser: values.parser,
    accountType: values["account-type"] as AccountType | undefined,
    password: values.password ?? process.env.BANK_PARSER_PASSWORD,
    includeRaw: values.raw,
  };
  const indent = values.compact ? undefined : 2;
  const output = async (data: unknown) => {
    const json = `${JSON.stringify(data, null, indent)}\n`;
    if (values.output) await writeFile(values.output, json, "utf8");
    else process.stdout.write(json);
  };

  const [command, ...rest] = positionals as [string, ...string[]];

  if (command === "banks") {
    await output(listBanks().map(({ id, name, eftCode }) => ({ id, name, eftCode })));
    return;
  }

  if (command === "inspect") {
    const file = rest[0] ?? fail("inspect needs a file");
    const doc = await readStatementFile(await readFile(file), {
      ...options,
      fileName: basename(file),
    });
    const bankId = options.bank ?? detectBank(doc)?.id ?? "unknown";
    const ctx = { options, bankId };
    const header = findHeader(doc);
    await output({
      format: doc.format,
      detectedBank: bankId,
      parserScores: listParsers()
        .filter((p) => p.formats.includes(doc.format))
        .map((p) => ({ id: p.id, score: p.detect(doc, ctx) })),
      tableHeader: header && {
        sheet: header.sheet.name,
        row: header.rowIndex,
        headers: header.headers,
        columns: header.columns,
      },
      sheets: doc.sheets.map((s) => ({ name: s.name, rows: s.rows.length })),
      lines: doc.lines,
    });
    process.stderr.write(
      "Warning: this output contains the personal data in the statement. Replace names, IBANs, card numbers and amounts before sharing it.\n",
    );
    return;
  }

  const files = positionals;
  const results = [];
  let failed = false;
  for (const file of files) {
    try {
      const doc = await readStatementFile(await readFile(file), {
        ...options,
        fileName: basename(file),
      });
      const statement = parseDocument(doc, options);
      for (const w of statement.source.warnings) process.stderr.write(`${file}: warning: ${w}\n`);
      results.push(statement);
    } catch (error) {
      failed = true;
      const message =
        error instanceof BankParserError
          ? `${error.code}: ${error.message}`
          : error instanceof Error
            ? error.message
            : String(error);
      process.stderr.write(`${file}: error: ${message}\n`);
    }
  }
  if (results.length > 0) await output(files.length === 1 ? results[0] : results);
  if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => fail(error instanceof Error ? error.message : String(error)));
