import { BankParserError } from "../core/errors.js";
import type { SourceDocument, SourceFormat } from "../types.js";
import { readCsv } from "./csv.js";
import { readHtml } from "./html.js";
import { type PdfReadOptions, readPdf } from "./pdf.js";
import { readXlsx } from "./xlsx.js";

function startsWith(bytes: Uint8Array, signature: number[]): boolean {
  return signature.every((b, i) => bytes[i] === b);
}

/** Detects the file format from its first bytes, falling back to the file extension. */
export function detectFormat(bytes: Uint8Array, fileName?: string): SourceFormat {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return "pdf"; // %PDF
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return "xlsx"; // ZIP
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    throw new BankParserError(
      "UNSUPPORTED_FORMAT",
      "Legacy binary .xls files are not supported. Open the file in Excel or LibreOffice and save it as .xlsx or .csv.",
    );
  }
  // Many "Excel" downloads are HTML. Look at the start, skipping BOM and whitespace.
  const head = new TextDecoder("utf-8")
    .decode(bytes.subarray(0, 2048))
    .replace(/^﻿/, "")
    .trimStart()
    .toLowerCase();
  if (/^(<!doctype html|<html|<table|<\?xml[^>]*>\s*<html|<meta)/.test(head)) return "html";
  if (/<table\b/.test(head) && /<tr\b/.test(head)) return "html";

  const ext = fileName?.toLowerCase().split(".").pop();
  if (ext === "pdf") return "pdf";
  if (ext === "xlsx") return "xlsx";
  if (ext === "html" || ext === "htm") return "html";
  return "csv";
}

export async function readDocument(
  bytes: Uint8Array,
  format: SourceFormat,
  fileName?: string,
  pdfOptions?: PdfReadOptions,
): Promise<SourceDocument> {
  switch (format) {
    case "csv":
      return readCsv(bytes, fileName);
    case "html":
      return readHtml(bytes, fileName);
    case "xlsx":
      return readXlsx(bytes, fileName);
    case "pdf":
      return readPdf(bytes, fileName, pdfOptions);
    default:
      throw new BankParserError("UNSUPPORTED_FORMAT", `Unknown format: ${String(format)}`);
  }
}

export { readCsv, readHtml, readPdf, readXlsx };
