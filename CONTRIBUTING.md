# Contributing

Thank you for wanting to contribute to bank-parser. This project grows when its users make their own banks' statements readable.

## Most valuable contributions

1. **Bank support:** try your bank's statement. If it works, report it; if it does not, write its parser. Guide: [docs/adding-a-bank.md](docs/adding-a-bank.md).
2. **Bug reports:** wrong signs, missed rows, wrong dates. Please include an **anonymized** version of the `npx bank-parser inspect` output.
3. **General improvements:** new column name synonyms, date and amount formats, documentation.

## The golden rule: no real data

**Real statements, names, IBANs, card numbers, national ID numbers (TCKN) or amounts** must never appear in issues, pull requests, test files or commit history. Data that enters commit history cannot be taken back, even if it is deleted later. Always make test data up; the guide explains how. A contribution that contains personal data will not be merged until it is fixed.

## Development setup

Node.js 20 or later is required.

```sh
git clone https://github.com/efelandtech/bank-parser.git
cd bank-parser
npm install
npm test
```

| Command | What it does |
| --- | --- |
| `npm test` | Runs the tests (vitest) |
| `npm run test:watch` | Reruns the tests on change |
| `npm run lint` | Lint and format check with Biome |
| `npm run format` | Fixes formatting automatically |
| `npm run typecheck` | TypeScript type check |
| `npm run build` | Builds `dist/` |
| `node dist/cli.js file.pdf` | Runs the built CLI locally |

## Project layout

```
src/
  index.ts              Public API: parseStatement, parseDocument, readStatementFile
  cli.ts                Command-line tool
  types.ts              Statement, Transaction, StatementParser...
  banks.ts              Bank list and bank detection
  readers/              File → SourceDocument (csv, xlsx, html, pdf, text encodings)
  parsers/generic/      Generic parsers that fit any bank (tables, PDF lines)
  parsers/banks/        Bank-specific parsers
  core/                 Parser selection, metadata extraction, finalizing (sorting, ids, balances)
  utils/                Amount, date, IBAN, installment and text helpers
schema/                 JSON Schema for the output
tests/                  Tests and synthetic file builders (tests/helpers/build.ts)
docs/                   Format and contribution docs
```

Data flow: **file → reader → `SourceDocument` → parser selection → parser → `finalizeStatement` → `Statement`**. Parsers never deal with file formats; they work only on lines (`lines`) and tables (`sheets`).

## Code conventions

- Everything is written in English: code, comments, error and warning messages, and documentation. Turkish appears only where it is data: column names and labels the parsers must match, bank names, and the contents of test statements.
- TypeScript `strict`. Use `unknown` and narrowing instead of `any`.
- Discuss new runtime dependencies in an issue first. The library must also run in browsers and React Native, so `node:` modules may be used only in `cli.ts`.
- Column names and labels are written "folded": lower case, without Turkish diacritics (`"islem tarihi"`). `fold()` turns both spellings into this form.
- Every behavior change needs a test. Every bug fix needs a test that reproduces the bug.

## Pull request process

1. Open an issue first for large changes.
2. Create a branch, e.g. `git checkout -b bank/examplebank-pdf`.
3. Make sure `npm run lint && npm run typecheck && npm test` passes.
4. Add user-facing changes to the "Unreleased" section of `CHANGELOG.md`.
5. Fill in the checklist in the pull request template.

Pull requests that change the output format (`Statement`) must also update `schema/statement.schema.json` and `docs/format.md`. Breaking changes bump `schemaVersion` and are discussed separately.

## Code of conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
