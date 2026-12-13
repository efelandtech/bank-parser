import { unzipSync } from "fflate";
import { BankParserError } from "../core/errors.js";
import type { Cell, Sheet, SourceDocument } from "../types.js";
import { decodeEntities } from "../utils/text.js";
import { rowsToLines } from "./lines.js";

// A small, dependency-light XLSX reader: values only, no formulas or formatting.
// It reads the first sheets of a workbook as a bank export would produce them.

const MAX_SHEETS = 20;
const MAX_ROWS = 100_000;
const MAX_COLS = 200;
/** Guards against ZIP bombs: no single part of a bank export comes near this. */
const MAX_PART_BYTES = 200 * 1024 * 1024;
const WANTED_PARTS =
  /^xl\/(workbook\.xml|sharedStrings\.xml|styles\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/i;

const utf8 = new TextDecoder("utf-8");

function attr(attrs: string, name: string): string | undefined {
  const m = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`).exec(attrs);
  return m ? decodeEntities(m[1] as string) : undefined;
}

/** Concatenated text of every <t> element (plain and rich-text runs), skipping phonetic hints. */
function textOf(xml: string): string {
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
  let out = "";
  for (const m of withoutPhonetic.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) out += m[1];
  return decodeEntities(out);
}

/** "A" → 0, "Z" → 25, "AA" → 26. */
function columnIndex(ref: string): number {
  let n = 0;
  for (const ch of ref) {
    const c = ch.charCodeAt(0);
    if (c < 65 || c > 90) break;
    n = n * 26 + (c - 64);
  }
  return n - 1;
}

// Built-in number formats that display dates (ECMA-376 §18.8.30).
const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

function isDateFormatCode(code: string): boolean {
  const stripped = code
    .replace(/"[^"]*"/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\\./g, "");
  return /[dy]/i.test(stripped) || /m{3,}/i.test(stripped) || /h+[^a-z]*m/i.test(stripped);
}

function dateStyles(stylesXml: string | undefined): Set<number> {
  const result = new Set<number>();
  if (!stylesXml) return result;
  const custom = new Map<number, string>();
  for (const m of stylesXml.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    const id = Number(attr(m[1] as string, "numFmtId"));
    const code = attr(m[1] as string, "formatCode");
    if (code !== undefined) custom.set(id, code);
  }
  const cellXfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(stylesXml)?.[1] ?? "";
  let index = 0;
  for (const m of cellXfs.matchAll(/<xf\b([^>]*?)(?:\/>|>)/g)) {
    const fmt = Number(attr(m[1] as string, "numFmtId") ?? 0);
    const code = custom.get(fmt);
    if (BUILTIN_DATE_FORMATS.has(fmt) || (code !== undefined && isDateFormatCode(code))) {
      result.add(index);
    }
    index++;
  }
  return result;
}

function serialToDate(serial: number, date1904: boolean): Date {
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.round(serial * 86400) * 1000);
}

function resolveTarget(target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = `xl/${target}`.split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== ".") out.push(p);
  }
  return out.join("/");
}

function parseSheet(
  xml: string,
  sharedStrings: string[],
  dateStyleIds: Set<number>,
  date1904: boolean,
): Cell[][] {
  const rows: Cell[][] = [];
  const data = /<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/.exec(xml)?.[1] ?? "";
  let nextRow = 0;
  for (const rowMatch of data.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(attr(rowMatch[1] as string, "r"));
    const rowIndex = Number.isFinite(r) && r > 0 ? r - 1 : nextRow;
    nextRow = rowIndex + 1;
    if (rowIndex >= MAX_ROWS) break;

    const row: Cell[] = [];
    let nextCol = 0;
    for (const c of (rowMatch[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1] as string;
      const body = c[2] ?? "";
      const ref = attr(attrs, "r");
      const col = ref ? columnIndex(ref) : nextCol;
      nextCol = col + 1;
      if (col < 0 || col >= MAX_COLS) continue;

      const type = attr(attrs, "t") ?? "n";
      const style = Number(attr(attrs, "s") ?? 0);
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let value: Cell = null;
      if (type === "s" && v !== undefined) value = sharedStrings[Number(v)] ?? null;
      else if (type === "inlineStr") value = textOf(body);
      else if (type === "str" && v !== undefined) value = decodeEntities(v);
      else if (type === "b" && v !== undefined) value = v === "1";
      else if (type === "d" && v !== undefined) value = new Date(v);
      else if (type === "n" && v !== undefined && v.trim() !== "") {
        const n = Number(v);
        value = Number.isFinite(n) && dateStyleIds.has(style) ? serialToDate(n, date1904) : n;
      }
      if (typeof value === "string") value = value.replace(/\s+/g, " ").trim();
      if (value === null || value === "") continue;
      while (row.length < col) row.push(null);
      row[col] = value;
    }
    while (rows.length < rowIndex) rows.push([]);
    rows[rowIndex] = row;
  }
  return rows;
}

export function readXlsx(bytes: Uint8Array, fileName?: string): SourceDocument {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!WANTED_PARTS.test(f.name)) return false;
        if (f.originalSize > MAX_PART_BYTES) throw new Error(`${f.name} is too large`);
        return true;
      },
    });
  } catch (cause) {
    throw new BankParserError("READ_FAILED", "Could not open the Excel file (invalid ZIP).", {
      cause,
    });
  }
  const text = (name: string): string | undefined => {
    const key = Object.keys(files).find((k) => k.toLowerCase() === name.toLowerCase());
    const data = key ? files[key] : undefined;
    return data ? utf8.decode(data) : undefined;
  };

  const workbook = text("xl/workbook.xml");
  if (!workbook) {
    throw new BankParserError("READ_FAILED", "Not an Excel workbook: xl/workbook.xml is missing.");
  }
  const date1904 = /<workbookPr\b[^>]*date1904\s*=\s*"(?:1|true)"/.test(workbook);

  const sharedXml = text("xl/sharedStrings.xml") ?? "";
  const sharedStrings = [...sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) =>
    textOf(m[1] as string),
  );
  const dateStyleIds = dateStyles(text("xl/styles.xml"));

  const rels = new Map<string, string>();
  for (const m of (text("xl/_rels/workbook.xml.rels") ?? "").matchAll(
    /<Relationship\b([^>]*)\/?>/g,
  )) {
    const id = attr(m[1] as string, "Id");
    const target = attr(m[1] as string, "Target");
    if (id && target) rels.set(id, resolveTarget(target));
  }

  const sheets: Sheet[] = [];
  for (const m of workbook.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    if (sheets.length >= MAX_SHEETS) break;
    const attrs = m[1] as string;
    const name = attr(attrs, "name") ?? `Sheet${sheets.length + 1}`;
    const relId = /\br:id\s*=\s*"([^"]*)"/.exec(attrs)?.[1];
    const path = relId ? rels.get(relId) : undefined;
    const xml = path ? text(path) : undefined;
    if (!xml) continue;
    sheets.push({ name, rows: parseSheet(xml, sharedStrings, dateStyleIds, date1904) });
  }

  return {
    format: "xlsx",
    fileName,
    sheets,
    lines: rowsToLines(sheets.flatMap((s) => s.rows)),
  };
}
