# bank-parser

An open-source TypeScript library and command-line tool that converts **CSV, Excel and PDF** statements from Turkish banks, both bank accounts and credit cards, into **one common JSON format**.

It is meant as infrastructure for personal finance apps, accounting tools and budget trackers. Instead of decoding each bank's file layout yourself, you call `parseStatement()` and get the same structure back every time.

```ts
import { readFile } from "node:fs/promises";
import { parseStatement } from "bank-parser";

const statement = await parseStatement(await readFile("statement.xlsx"), {
  fileName: "statement.xlsx",
});

for (const t of statement.transactions) {
  console.log(t.date, t.description, t.amount); // 2026-12-13 MARKET ALIŞVERİŞİ -1250.5
}
```

## Why

Every bank exports statements differently. One sends a `;`-separated CSV in Windows-1254. Another sends an `.xls` file that is really HTML. A third sends a PDF where the columns are flattened into text. Amounts may be printed as `1.234,56` or `1.234,56-`, or split into separate debit and credit columns. Dates may be `13.12.2026` or `13 Aralık 2026`. Card statements print purchases as positive, while account statements print them as negative. `bank-parser` reduces all of this to a single contract.

## Features

- **Formats:** CSV (UTF-8, UTF-16 and Windows-1254; the `;` `,` and tab separators are detected automatically), Excel `.xlsx`, the HTML `.xls` files banks offer as "Excel" downloads, and text-based PDF (encrypted PDFs included).
- **Bank detection:** from the EFT bank code inside the IBAN and from the bank's name in the header. 22 banks are defined.
- **Common format:** amounts are always signed from the account holder's point of view (money out is negative, on credit cards too). Dates are `YYYY-MM-DD`, and transactions are sorted oldest first.
- **Safe to re-import:** every transaction has a deterministic `id`, so reading the same statement twice gives the same ids.
- **Self-checking:** when there is a balance column, the running balance is verified and any mismatch is reported in `warnings`.
- **Credit card summary:** statement date, payment due date, total due, minimum payment, limit, and installments (`3/12`).
- **Light and portable:** the only runtime dependencies are `fflate` (zip) and `pdfjs-dist` (PDF), and pdf.js is loaded only when a PDF is read. Runs on Node 20+, in browsers and in React Native.
- **JSON Schema:** output can be validated with [`schema/statement.schema.json`](schema/statement.schema.json).

## Installation

```sh
npm install bank-parser
```

## Command line

```sh
npx bank-parser statement.pdf                 # print JSON
npx bank-parser *.csv -o all.json             # several files → an array
npx bank-parser card.pdf --bank garanti       # skip bank detection
BANK_PARSER_PASSWORD=12345 npx bank-parser encrypted.pdf
npx bank-parser inspect statement.xlsx        # show how the file is read
npx bank-parser banks                         # list known banks
```

Warnings go to stderr, and the exit code is 1 if any file could not be read. You can also pass the password with `--password`, but the environment variable is safer because it stays out of shell history.

## Library

```ts
import { parseStatement, BankParserError } from "bank-parser";

try {
  const s = await parseStatement(bytes, {
    fileName: "statement.pdf",   // helps format detection
    password: "...",             // encrypted PDF
    bank: "isbank",              // optional: skip bank detection
    accountType: "credit_card",  // optional: skip account type detection
    includeRaw: true,            // attach the source row to each transaction
  });
} catch (e) {
  if (e instanceof BankParserError && e.code === "PASSWORD_REQUIRED") {
    // ask the user for the password
  }
}
```

`bytes` may be a `Uint8Array`, an `ArrayBuffer`, a Node `Buffer` or, for CSV and HTML, a string.

**PDF in browsers and React Native:** set up pdf.js (with its worker) for your environment and pass it in:

```ts
import * as pdfjs from "pdfjs-dist";
pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.mjs";
await parseStatement(bytes, { fileName: "statement.pdf", pdfjs });
```

Error codes: `UNSUPPORTED_FORMAT`, `PASSWORD_REQUIRED`, `INVALID_PASSWORD`, `NO_PARSER`, `READ_FAILED`.

## Output format

```jsonc
{
  "schemaVersion": "1.0",
  "bank": { "id": "garanti", "name": "Garanti BBVA" },
  "account": {
    "type": "checking",               // checking | savings | credit_card | unknown
    "iban": "TR...",
    "holderName": "Ayşe Yılmaz",
    "currency": "TRY"
  },
  "period": { "start": "2026-12-01", "end": "2026-12-31" },
  "balances": { "opening": 12500, "closing": 31249.5 },
  "transactions": [
    {
      "id": "9f2c41d07ab3e815",       // deterministic, stable across re-imports
      "date": "2026-12-13",
      "valueDate": "2026-12-13",
      "description": "MARKET ALIŞVERİŞİ",
      "amount": -1250.5,              // negative = money out
      "currency": "TRY",
      "direction": "out",
      "balance": 11249.5,
      "installment": { "current": 3, "total": 12 }
    }
  ],
  "source": { "format": "csv", "parser": "generic-table", "fileName": "transactions.csv", "warnings": [] }
}
```

Credit card statements also have `creditCard: { statementDate, dueDate, totalDue, minimumDue, limit, availableLimit }`. See [docs/format.md](docs/format.md) for the full field reference.

## Bank support

Today every file is read by one of two **generic parsers**:

| Parser | Formats | How it works |
| --- | --- | --- |
| `generic-table` | CSV, XLSX, HTML | Finds the header row from Turkish column names (Tarih, Açıklama, Tutar, Borç/Alacak, Bakiye, B/A, Valör, Taksit…) |
| `generic-pdf` | PDF | Treats lines that start with a date and end with an amount as transactions; works out the sign of unsigned amounts from the running balance |

The generic parsers read most exports, but every bank has its quirks. **No bank-specific parser has been verified against a real statement yet.** That is the most needed contribution: try your bank's statement, report the result [in an issue](https://github.com/efelandtech/bank-parser/issues/new/choose), or write its parser.

Known banks: Ziraat, Halkbank, VakıfBank, TEB, Akbank, Şekerbank, Garanti BBVA, İş Bankası, Yapı Kredi, ING, Fibabanka, QNB, HSBC, DenizBank, Odeabank, Albaraka, Kuveyt Türk, Türkiye Finans, Ziraat Katılım, Vakıf Katılım, Emlak Katılım, Enpara (`npx bank-parser banks`).

**Not supported:** legacy binary `.xls` (save it as `.xlsx` in Excel) and scanned (image) PDFs, since there is no OCR.

## Contributing

Contributions are welcome. Before you start, read [CONTRIBUTING.md](CONTRIBUTING.md). To add a bank, read [docs/adding-a-bank.md](docs/adding-a-bank.md).

```sh
npm install
npm test          # vitest
npm run lint      # biome
npm run typecheck
npm run build
```

## Privacy

Statements contain personal and financial data. `bank-parser` processes files entirely locally and makes no network requests. **Never attach real statements to issues, pull requests or test files.** Test data must be entirely made up. See [SECURITY.md](SECURITY.md) for details.

## License

[MIT](LICENSE)
