import type { Cell, Sheet, SourceDocument } from "../types.js";
import { decodeEntities } from "../utils/text.js";
import { decodeText, decodeWindows1254 } from "./encoding.js";
import { rowsToLines } from "./lines.js";

function cellText(html: string): string {
  const withBreaks = html.replace(/<br\s*\/?>/gi, " ");
  return decodeEntities(withBreaks.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Reads every <table> in an HTML document. Many Turkish banks offer an "Excel" download
 * that is really an HTML table saved with an .xls extension.
 * Nested tables are flattened; colspan is expanded with empty cells.
 */
export function readHtml(bytes: Uint8Array, fileName?: string): SourceDocument {
  const head = decodeWindows1254(bytes.subarray(0, 4096));
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1];
  const html = decodeText(bytes, charset)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "");

  const sheets: Sheet[] = [];
  const tables = html.split(/<table\b[^>]*>/i).slice(1);
  tables.forEach((table, index) => {
    const rows: Cell[][] = [];
    for (const tr of table.matchAll(/<tr\b[^>]*>([\s\S]*?)(?=<tr\b|<\/table>|$)/gi)) {
      const row: Cell[] = [];
      for (const td of (tr[1] as string).matchAll(
        /<t([dh])\b([^>]*)>([\s\S]*?)(?=<t[dh]\b|<\/tr>|$)/gi,
      )) {
        row.push(cellText((td[3] as string).replace(/<\/t[dh]>[\s\S]*$/i, "")));
        const span = Number(/colspan\s*=\s*["']?(\d+)/i.exec(td[2] as string)?.[1] ?? 1);
        for (let i = 1; i < Math.min(span, 50); i++) row.push("");
      }
      if (row.some((c) => c !== "")) rows.push(row);
    }
    if (rows.length > 0) sheets.push({ name: `table${index + 1}`, rows });
  });

  return {
    format: "html",
    fileName,
    sheets,
    lines: rowsToLines(sheets.flatMap((s) => s.rows)),
  };
}
