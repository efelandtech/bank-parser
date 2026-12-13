import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import schema from "../schema/statement.schema.json" with { type: "json" };
import { parseStatement } from "../src/index.js";
import { buildXlsx } from "./helpers/build.js";

// Keeps schema/statement.schema.json in step with what the library actually emits.
describe("JSON Schema", () => {
  const validate = new Ajv2020({ allErrors: true }).compile(schema);

  it("accepts a full card statement and a full account statement", async () => {
    const card = await parseStatement(
      `<table>
        <tr><td>Kredi Kartı Hesap Özeti</td></tr>
        <tr><td>Kart No</td><td>1234 56** **** 7890</td></tr>
        <tr><td>Son Ödeme Tarihi</td><td>30.12.2026</td></tr>
        <tr><td>Dönem Borcu</td><td>100,00</td></tr>
        <tr><td>İşlem Tarihi</td><td>Açıklama</td><td>Tutar</td></tr>
        <tr><td>01.12.2026</td><td>MAĞAZA 2/3 TAKSİT</td><td>100,00</td></tr>
      </table>`,
      { includeRaw: true },
    );
    const account = await parseStatement(
      buildXlsx([
        ["Hesap No", "12345678"],
        ["Tarih", "Valör", "Açıklama", "Tutar", "Bakiye", "Para Birimi", "Dekont No", "Kategori"],
        [new Date(Date.UTC(2026, 11, 1)), "01.12.2026", "MAAŞ", 1000, 1500, "TL", "1", "Gelir"],
      ]),
      { fileName: "hesap.xlsx", includeRaw: true },
    );
    for (const statement of [card, account]) {
      const ok = validate(statement);
      expect(validate.errors ?? []).toEqual([]);
      expect(ok).toBe(true);
    }
    expect(card.creditCard).toBeDefined();
    expect(account.transactions[0]).toMatchObject({ category: "Gelir", reference: "1" });
  });
});
