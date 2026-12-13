# Adding a bank

This guide explains what to do when the generic parsers do not read a bank's statement correctly. Often a few lines of configuration are enough.

## 1. Try it first

```sh
npx bank-parser statement.xlsx
```

If the result is correct (dates, amounts, **signs**, balances), the bank does not need its own parser. Please still [open an issue](https://github.com/efelandtech/bank-parser/issues/new/choose) saying something like "Bank X, XLSX, works", so the support table can be updated.

If `warnings` contains "Running balance does not add up", or the signs come out inverted, read on.

## 2. See how the file is read

```sh
npx bank-parser inspect statement.pdf > inspect.json
```

This output shows the detected bank, each parser's confidence score, the table header that was found, and the file's text line by line. Parsers work on exactly these lines (`lines`) and tables (`sheets`).

> **This output contains your personal data.** Before sharing it, read "Synthetic test data" below.

## 3. Which approach?

| Situation | Solution |
| --- | --- |
| The table is not found because a column name differs (e.g. "İşlem Açıklaması (Detay)") | **Extra column names** with `createTableParser` |
| Signs are wrong on a card statement | `cardSign: "flip"` or `"keep"` |
| PDF transaction lines do not start with a date, wrap over several lines, or have extra columns | Write a **custom parser** |

### With configuration (table files)

`src/parsers/banks/examplebank.ts`:

```ts
import { createTableParser } from "../generic/table.js";

export const examplebankTable = createTableParser({
  id: "examplebank-table",
  bankId: "examplebank",          // the id in src/banks.ts
  aliases: {
    // Write them folded: lower case, no Turkish diacritics.
    // "İşlem Açıklaması" → "islem aciklamasi"
    description: ["islem aciklamasi detay"],
    amount: ["islem tutari tl"],
  },
  cardSign: "auto",
});
```

### Custom parser (usually PDF)

A `StatementParser` has only four parts:

```ts
import type { StatementParser } from "../../types.js";
import { extractMeta } from "../../core/meta.js";
import { parseAmount } from "../../utils/amount.js";
import { parseDate } from "../../utils/date.js";

export const examplebankPdf: StatementParser = {
  id: "examplebank-pdf",
  bankId: "examplebank",
  formats: ["pdf"],

  // 0 = cannot read this, 1 = certainly mine. Look for phrases only this bank prints.
  detect(doc, ctx) {
    if (ctx.bankId !== "examplebank") return 0;
    return doc.lines.some((l) => l.includes("EXAMPLEBANK HESAP ÖZETİ")) ? 0.9 : 0;
  },

  parse(doc, ctx) {
    const meta = extractMeta(doc.lines); // IBAN, card number, due date...
    const transactions = [];
    for (const line of doc.lines) {
      const m = /^(\d{2}\.\d{2}\.\d{4})\s+(.+?)\s{2,}([\d.]+,\d{2}-?)$/.exec(line);
      if (!m) continue;
      transactions.push({
        date: parseDate(m[1] ?? null) as string,
        description: m[2] ?? "",
        amount: -(parseAmount(m[3]) ?? 0), // card purchases must be negative
      });
    }
    return {
      account: { type: "credit_card", cardNumberMasked: meta.cardNumberMasked, currency: "TRY" },
      creditCard: meta.creditCard,
      transactions,
    };
  },
};
```

Sorting, ids, `direction`, the period and the opening and closing balances are filled in afterwards. Return only the transactions and whatever facts you can find.

In PDF lines, columns are separated by **two spaces**: the reader marks wide horizontal gaps that way. Use `\s{2,}` in your patterns to match a column boundary.

## 4. Register it

- If the bank is not listed, add it to `src/banks.ts` (id, name, 5-digit EFT code, keywords).
- Add the parser to the `BANK_PARSERS` array in `src/parsers/banks/index.ts`.

## 5. Write a test with synthetic test data

Every bank-specific parser needs a test whose data **mimics that bank's real layout exactly but is entirely made up**. Put it in `tests/banks/examplebank.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseStatement } from "../../src/index.js";
import { buildPdf, buildXlsx, makeIban } from "../helpers/build.js";
```

- `buildXlsx(rows)`: builds an Excel file (`Date` cells are written as dates).
- `buildPdf(lines)`: builds a one-page PDF from `[x, text]` cells (ASCII only).
- `makeIban(eftCode, accountNumber)`: a fake IBAN with a valid checksum.
- Plain text is enough for CSV and HTML. Use `encode1254(text)` for Windows-1254.

If you start from a real statement:

1. Keep the layout: headers, column order, blank rows, date and amount formats, subtotal rows.
2. **Change everything else:** names, IBANs, account and card numbers, addresses, national ID numbers (TCKN), merchant names, amounts and dates. This includes counterparty names and IBANs inside descriptions.
3. Never add the real file to the repository. The `samples/` and `private/` folders are in `.gitignore`; use them for local experiments.

At a minimum, your test should check: bank and parser selection, dates, amounts and **signs**, balances (if any), and that `warnings` is empty.

## 6. Open a pull request

Make sure `npm run lint && npm run typecheck && npm test` passes. In the PR description, say which file type (CSV/XLSX/PDF, account or card) and which export, from which period, your test data mimics. Banks change their layouts, and this information helps later.
