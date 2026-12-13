# Output format (schemaVersion 1.0)

The machine-readable definition is [`schema/statement.schema.json`](../schema/statement.schema.json). The package also exports it as `bank-parser/schema.json`.

Fields without a value are left out of the output entirely; `null` is never written.

## Rules

| Topic | Rule |
| --- | --- |
| Dates | `YYYY-MM-DD`, with no time zone. Excel date cells are read as UTC. |
| Amounts | JSON numbers rounded to 2 decimals. If you do arithmetic on money, convert to kuruş (minor units) first: `Math.round(amount * 100)`. |
| Sign | **From the account holder's point of view.** Negative means money leaving your pocket (purchases, outgoing transfers, fees); positive means money coming in. This holds for credit cards too: a purchase is negative, while a payment to the card or a refund is positive. |
| `direction` | `"out"` when `amount < 0`, otherwise `"in"`. Provided for convenience. |
| Order | Transactions are sorted by date, oldest first. Transactions on the same day keep the order of the statement (statements printed newest first are reversed). |
| Currency | ISO 4217 (`TRY`, `USD`, `EUR`…). `TL` becomes `TRY`. Defaults to `TRY` when none is found. |
| `id` | 16 hex characters derived from the bank, account, date, amount and description. Identical transactions on the same day are told apart by their position. The same file always produces the same ids. |

## Fields

### `account`

| Field | Description |
| --- | --- |
| `type` | `checking` (current account), `savings` (time deposit or savings), `credit_card`, `unknown` |
| `iban` | No spaces, upper case. The first valid (checksum-verified) Turkish IBAN in the header. |
| `accountNumber` | From the "Hesap No" (account number) label. |
| `cardNumberMasked` | As printed, e.g. `5528 79** **** 1234`. A full card number is never produced. |
| `holderName` | From labels such as "Ad Soyad", "Müşteri Adı" or "Kart Sahibi" (name, customer name, cardholder). |
| `currency` | The account's currency. Transactions get it too unless their own currency is given. |

### `balances`

`opening` is the balance at the start of the period. It is taken from the statement when printed ("Devreden Bakiye", balance carried forward); otherwise it is computed from the first transaction's balance minus its amount. `closing` is the last transaction's balance, or the closing balance printed on the statement.

### `creditCard`

Present only when `account.type === "credit_card"`: `statementDate` (statement closing date), `dueDate` (payment due date), `totalDue` (statement balance), `minimumDue` (minimum payment), `limit`, `availableLimit`.

### `transactions[]`

| Field | Description |
| --- | --- |
| `id`, `date`, `description`, `amount`, `currency`, `direction` | Always present. |
| `valueDate` | Value date. |
| `balance` | Balance after the transaction. |
| `reference` | Receipt or reference number. |
| `category` | The category given by the bank. bank-parser does not guess categories. |
| `installment` | `{ current, total }`, e.g. the 3rd of 12 installments. |
| `raw` | With `includeRaw: true`: the source row, mapping column header to cell text. |

### `source`

`format` (`csv` · `xlsx` · `html` · `pdf`), `parser` (the id of the parser used), `fileName`, `warnings`. If `warnings` is not empty, check the result before relying on it: skipped rows, balance mismatches and guesses are reported there.

## Versioning

`schemaVersion` changes only on breaking changes, such as a removed field or a changed meaning. Adding optional fields does not change it, so ignore fields you do not know when reading.
