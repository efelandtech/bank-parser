import type { Cell } from "../types.js";
import { cellToString } from "../utils/text.js";

/** Text lines for tabular files: non-empty cells joined by two spaces. */
export function rowsToLines(rows: Cell[][]): string[] {
  return rows
    .map((r) =>
      r
        .map(cellToString)
        .filter((c) => c !== "")
        .join("  "),
    )
    .filter((l) => l !== "");
}
