import { describe, expect, it } from "vitest";
import {
  BankParserError,
  detectFormat,
  parseDocument,
  parseStatement,
  registerParser,
  type SourceDocument,
} from "../src/index.js";
import { buildPdf, buildXlsx, encode1254, makeIban } from "./helpers/build.js";

// All names, IBANs and amounts below are invented.

describe("CSV account statement (Windows-1254, newest first)", () => {
  const iban = makeIban("00062", "6297000012345678");
  const csv = [
    "Hesap Hareketleri",
    "Ad Soyad;Ayşe Yılmaz",
    `IBAN;${iban}`,
    "Para Birimi;TL",
    "",
    "Tarih;Açıklama;Tutar;Bakiye;Dekont No",
    "14.12.2026;MAAŞ ÖDEMESİ;25.000,00;31.249,50;D-3",
    "14.12.2026;KİRA ÖDEMESİ;-5.000,00;6.249,50;D-2",
    "13.12.2026;MARKET ALIŞVERİŞİ ŞİŞLİ;-1.250,50;11.249,50;D-1",
    ";Toplam;18.749,50;;",
  ].join("\r\n");

  it("parses, reverses to oldest first and derives balances", async () => {
    const s = await parseStatement(encode1254(csv), { fileName: "hareketler.csv" });

    expect(s.bank).toEqual({ id: "garanti", name: "Garanti BBVA" });
    expect(s.source).toMatchObject({ format: "csv", parser: "generic-table" });
    expect(s.account).toMatchObject({ iban, holderName: "Ayşe Yılmaz", currency: "TRY" });

    expect(s.transactions.map((t) => [t.date, t.description, t.amount, t.balance])).toEqual([
      ["2026-12-13", "MARKET ALIŞVERİŞİ ŞİŞLİ", -1250.5, 11249.5],
      ["2026-12-14", "KİRA ÖDEMESİ", -5000, 6249.5],
      ["2026-12-14", "MAAŞ ÖDEMESİ", 25000, 31249.5],
    ]);
    expect(s.transactions[0]).toMatchObject({
      direction: "out",
      reference: "D-1",
      currency: "TRY",
    });
    expect(s.balances).toEqual({ opening: 12500, closing: 31249.5 });
    expect(s.period).toEqual({ start: "2026-12-13", end: "2026-12-14" });
    expect(s.source.warnings).toEqual([
      "1 row(s) with an amount but no date were skipped (totals?).",
    ]);
  });

  it("gives the same ids on every run, and distinct ids to identical rows", async () => {
    const twice = `${csv}\r\n13.12.2026;MARKET ALIŞVERİŞİ ŞİŞLİ;-1.250,50;;`;
    const a = await parseStatement(encode1254(twice));
    const b = await parseStatement(encode1254(twice));
    expect(a.transactions.map((t) => t.id)).toEqual(b.transactions.map((t) => t.id));
    expect(new Set(a.transactions.map((t) => t.id)).size).toBe(a.transactions.length);
    expect(a.transactions[0]?.id).toMatch(/^[0-9a-f]{16}$/);
  });

  it("includes the source row with includeRaw", async () => {
    const s = await parseStatement(encode1254(csv), { includeRaw: true });
    expect(s.transactions[0]?.raw).toMatchObject({ Tarih: "13.12.2026", Tutar: "-1.250,50" });
  });
});

describe("HTML '.xls' credit card statement", () => {
  const html = `<html><head><meta charset="utf-8"></head><body>
    <table>
      <tr><td>Kredi Kartı Hesap Özeti</td></tr>
      <tr><td>Kart Numarası</td><td>5555 12** **** 9876</td></tr>
      <tr><td>Hesap Kesim Tarihi</td><td>20.12.2026</td></tr>
      <tr><td>Son Ödeme Tarihi</td><td>30.12.2026</td></tr>
      <tr><td>Dönem Borcu</td><td>4.035,00 TL</td></tr>
      <tr><td>Asgari Ödeme Tutarı</td><td>1.614,00 TL</td></tr>
    </table>
    <table>
      <tr><th>İşlem Tarihi</th><th>Açıklama</th><th>Taksit</th><th>Tutar (TL)</th></tr>
      <tr><td>01.12.2026</td><td>KAFE &amp; RESTORAN</td><td></td><td>335,00</td></tr>
      <tr><td>05.12.2026</td><td>ELEKTRONİK MAĞAZASI</td><td>2/6</td><td>1.500,00</td></tr>
      <tr><td>10.12.2026</td><td>ÖDEME - TEŞEKKÜR EDERİZ</td><td></td><td>-2.000,00</td></tr>
      <tr><td>15.12.2026</td><td>MARKET</td><td></td><td>4.200,00</td></tr>
    </table></body></html>`;

  it("detects HTML even with an .xls name", () => {
    expect(detectFormat(new TextEncoder().encode(html), "ekstre.xls")).toBe("html");
  });

  it("flips card amounts so purchases are negative and reads the summary", async () => {
    const s = await parseStatement(html, { fileName: "ekstre.xls" });
    expect(s.account).toMatchObject({
      type: "credit_card",
      cardNumberMasked: "5555 12** **** 9876",
    });
    expect(s.creditCard).toEqual({
      statementDate: "2026-12-20",
      dueDate: "2026-12-30",
      totalDue: 4035,
      minimumDue: 1614,
    });
    expect(s.transactions.map((t) => [t.description, t.amount, t.direction])).toEqual([
      ["KAFE & RESTORAN", -335, "out"],
      ["ELEKTRONİK MAĞAZASI", -1500, "out"],
      ["ÖDEME - TEŞEKKÜR EDERİZ", 2000, "in"],
      ["MARKET", -4200, "out"],
    ]);
    expect(s.transactions[1]?.installment).toEqual({ current: 2, total: 6 });
  });
});

describe("XLSX with date cells and debit/credit columns", () => {
  const d = (day: number) => new Date(Date.UTC(2026, 11, day));
  const xlsx = buildXlsx([
    ["Vadesiz Hesap Ekstresi"],
    ["Hesap No", "1234-5678901"],
    [],
    ["Tarih", "Valör", "İşlem Tipi", "Açıklama", "Borç", "Alacak", "Bakiye"],
    [d(1), d(1), "EFT", "GELEN EFT ALİ VELİ", null, 1500, 2500],
    [d(2), d(3), "POS", "KIRTASİYE", 120.4, null, 2379.6],
    [null, null, null, "ANKARA ŞUBESİ", null, null, null],
    [d(5), d(5), "MASRAF", "HESAP İŞLETİM ÜCRETİ", "12,50", null, 2367.1],
  ]);

  it("reads typed cells, prefers exact header names and joins wrapped descriptions", async () => {
    const s = await parseStatement(xlsx, { fileName: "hesap.xlsx" });
    expect(s.source.format).toBe("xlsx");
    expect(s.account).toMatchObject({ type: "checking", accountNumber: "1234-5678901" });
    expect(s.transactions.map((t) => [t.date, t.valueDate, t.description, t.amount])).toEqual([
      ["2026-12-01", "2026-12-01", "GELEN EFT ALİ VELİ", 1500],
      ["2026-12-02", "2026-12-03", "KIRTASİYE ANKARA ŞUBESİ", -120.4],
      ["2026-12-05", "2026-12-05", "HESAP İŞLETİM ÜCRETİ", -12.5],
    ]);
    expect(s.balances).toEqual({ opening: 1000, closing: 2367.1 });
    expect(s.source.warnings).toEqual([]);
  });

  it("warns when the running balance does not add up", async () => {
    const broken = buildXlsx([
      ["Tarih", "Açıklama", "Tutar", "Bakiye"],
      [d(1), "A", 100, 100],
      [d(2), "B", 50, 50],
      [d(3), "C", 25, 25],
    ]);
    const s = await parseStatement(broken);
    expect(s.source.warnings.join(" ")).toMatch(/does not add up for 2 of 2.*inverted/);
  });
});

describe("PDF account statement", () => {
  const iban = makeIban("00064", "1000000000000042");
  const pdf = buildPdf([
    [[40, "Turkiye Is Bankasi A.S."]],
    [[40, "Hesap Ekstresi"]],
    [[40, `IBAN: ${iban}`]],
    [
      [40, "Tarih"],
      [110, "Aciklama"],
      [380, "Tutar"],
      [470, "Bakiye"],
    ],
    [
      [40, "01.12.2026"],
      [110, "DEVREDEN BAKIYE"],
      [470, "1.000,00"],
    ],
    [
      [40, "02.12.2026"],
      [110, "ELEKTRIK FATURASI"],
      [380, "250,00"],
      [470, "750,00"],
    ],
    [
      [40, "03.12.2026"],
      [110, "GELEN HAVALE"],
      [380, "1.000,00"],
      [470, "1.750,00"],
    ],
    [
      [40, "04.12.2026"],
      [110, "ATM PARA CEKME"],
      [380, "500,00"],
      [470, "1.250,00"],
    ],
  ]);

  it("rebuilds lines, infers signs from the balance and detects the bank", async () => {
    // A Node Buffer, as fs.readFile returns it.
    const s = await parseStatement(Buffer.from(pdf), { fileName: "ekstre.pdf" });
    expect(s.bank.id).toBe("isbank");
    expect(s.source).toMatchObject({ format: "pdf", parser: "generic-pdf" });
    expect(s.account.iban).toBe(iban);
    expect(s.transactions.map((t) => [t.date, t.description, t.amount, t.balance])).toEqual([
      ["2026-12-02", "ELEKTRIK FATURASI", -250, 750],
      ["2026-12-03", "GELEN HAVALE", 1000, 1750],
      ["2026-12-04", "ATM PARA CEKME", -500, 1250],
    ]);
    expect(s.balances).toEqual({ opening: 1000, closing: 1250 });
    expect(s.source.warnings).toEqual([
      "Amounts had no sign; signs were inferred from the running balance.",
    ]);
  });
});

describe("parser selection", () => {
  it("lets a bank-specific parser win for its bank", () => {
    registerParser({
      id: "test-bank",
      bankId: "akbank",
      formats: ["csv"],
      detect: (_doc, ctx) => (ctx.bankId === "akbank" ? 0.5 : 0),
      parse: () => ({ transactions: [{ date: "2026-12-01", description: "X", amount: -1 }] }),
    });
    const doc: SourceDocument = {
      format: "csv",
      sheets: [
        {
          name: "csv",
          rows: [
            ["Tarih", "Açıklama", "Tutar"],
            ["01.12.2026", "Y", "5"],
          ],
        },
      ],
      lines: ["Akbank T.A.S.", "Tarih  Açıklama  Tutar", "01.12.2026  Y  5"],
    };
    expect(parseDocument(doc).source.parser).toBe("test-bank");
    expect(parseDocument(doc, { bank: "garanti" }).source.parser).toBe("generic-table");
  });

  it("explains unsupported files", async () => {
    const xls = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]);
    await expect(parseStatement(xls)).rejects.toMatchObject({ code: "UNSUPPORTED_FORMAT" });
    await expect(parseStatement("merhaba dünya")).rejects.toBeInstanceOf(BankParserError);
  });
});
