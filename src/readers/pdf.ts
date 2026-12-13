import { BankParserError } from "../core/errors.js";
import type { SourceDocument } from "../types.js";

interface PdfTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
}

interface PdfjsLike {
  getDocument(params: Record<string, unknown>): {
    promise: Promise<{
      numPages: number;
      getPage(n: number): Promise<{
        getTextContent(): Promise<{ items: unknown[] }>;
      }>;
    }>;
    destroy(): Promise<void>;
  };
}

export interface PdfReadOptions {
  password?: string;
  /**
   * A pdf.js module to use instead of importing `pdfjs-dist` (e.g. one already set up with a
   * worker in a browser or React Native app).
   */
  pdfjs?: unknown;
}

let cachedPdfjs: Promise<PdfjsLike> | undefined;

function loadPdfjs(): Promise<PdfjsLike> {
  cachedPdfjs ??= import("pdfjs-dist/legacy/build/pdf.mjs").then(
    (m) => m as unknown as PdfjsLike,
    (cause) => {
      cachedPdfjs = undefined;
      throw new BankParserError(
        "READ_FAILED",
        "Reading PDF files needs the 'pdfjs-dist' package, which could not be loaded.",
        { cause },
      );
    },
  );
  return cachedPdfjs;
}

function isTextItem(item: unknown): item is PdfTextItem {
  return typeof item === "object" && item !== null && "str" in item && "transform" in item;
}

/**
 * Rebuilds visual lines from positioned text: items whose baselines are within half a glyph
 * height share a line and are ordered left to right. A horizontal gap wider than about one
 * character becomes two spaces, so column boundaries survive as "  " in the line text.
 */
export function itemsToLines(items: PdfTextItem[]): string[] {
  const visible = items.filter((i) => i.str.trim() !== "");
  const rows: { y: number; size: number; items: PdfTextItem[] }[] = [];
  for (const item of visible) {
    const y = item.transform[5] ?? 0;
    const size = Math.abs(item.height || item.transform[3] || 10);
    const row = rows.find((r) => Math.abs(r.y - y) <= Math.max(r.size, size) * 0.5);
    if (row) row.items.push(item);
    else rows.push({ y, size, items: [item] });
  }
  rows.sort((a, b) => b.y - a.y);

  return rows.map((row) => {
    row.items.sort((a, b) => (a.transform[4] ?? 0) - (b.transform[4] ?? 0));
    let line = "";
    let prevEnd: number | undefined;
    for (const item of row.items) {
      const x = item.transform[4] ?? 0;
      if (prevEnd !== undefined) {
        const gap = x - prevEnd;
        const charWidth = item.str.length > 0 ? item.width / item.str.length : row.size / 2;
        if (gap > Math.max(charWidth, row.size * 0.4) * 1.2) line += "  ";
        else if (gap > row.size * 0.1 && !line.endsWith(" ")) line += " ";
      }
      line += item.str;
      prevEnd = x + item.width;
    }
    return line.replace(/[ \t]+$/, "").replace(/^\s+/, "");
  });
}

export async function readPdf(
  bytes: Uint8Array,
  fileName?: string,
  options: PdfReadOptions = {},
): Promise<SourceDocument> {
  const pdfjs = (options.pdfjs as PdfjsLike | undefined) ?? (await loadPdfjs());
  // pdf.js may transfer (detach) the buffer it is given, and rejects Node Buffers, so hand it
  // a plain Uint8Array copy.
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    password: options.password,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });

  let doc: Awaited<typeof task.promise>;
  try {
    doc = await task.promise;
  } catch (cause) {
    const e = cause as { name?: string; code?: number };
    if (e?.name === "PasswordException") {
      const wrong = e.code === 2;
      throw new BankParserError(
        wrong ? "INVALID_PASSWORD" : "PASSWORD_REQUIRED",
        wrong
          ? "The PDF password is wrong."
          : "The PDF is password-protected; pass the password with the `password` option.",
        { cause },
      );
    }
    throw new BankParserError("READ_FAILED", "Could not open the PDF file.", { cause });
  }

  const lines: string[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      lines.push(...itemsToLines(content.items.filter(isTextItem)));
    }
  } finally {
    await task.destroy();
  }

  return { format: "pdf", fileName, sheets: [], lines: lines.filter((l) => l !== "") };
}
