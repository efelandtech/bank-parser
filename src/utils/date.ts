import type { Cell } from "../types.js";
import { fold } from "./text.js";

const MONTHS: Record<string, number> = {
  ocak: 1,
  oca: 1,
  subat: 2,
  sub: 2,
  mart: 3,
  mar: 3,
  nisan: 4,
  nis: 4,
  mayis: 5,
  may: 5,
  haziran: 6,
  haz: 6,
  temmuz: 7,
  tem: 7,
  agustos: 8,
  agu: 8,
  eylul: 9,
  eyl: 9,
  ekim: 10,
  eki: 10,
  kasim: 11,
  kas: 11,
  aralik: 12,
  ara: 12,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Builds `YYYY-MM-DD`, or undefined if the date does not exist (e.g. 31.02). */
export function isoDate(year: number, month: number, day: number): string | undefined {
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 1900 || year > 2200) {
    return undefined;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return undefined;
  return `${year}-${pad(month)}-${pad(day)}`;
}

const NUMERIC_DMY =
  /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})(?:[\sT]+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?)?$/;
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;
const TEXT_MONTH = /^(\d{1,2})[\s./-]+([a-z]+)[\s./-]+(\d{4})$/;

/**
 * Parses a date as printed in Turkish statements into `YYYY-MM-DD`.
 * Accepts `13.12.2026`, `13/12/2026`, `13-12-26`, `13.12.2026 14:05`, `2026-12-13`,
 * `13 Aralık 2026`, `13 ARA 2026` and Date objects (read as UTC).
 * Day comes before month, as in Turkey.
 */
export function parseDate(value: Cell | undefined): string | undefined {
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return undefined;
    return isoDate(value.getUTCFullYear(), value.getUTCMonth() + 1, value.getUTCDate());
  }
  if (typeof value !== "string") return undefined;
  const s = value.trim();

  let m = NUMERIC_DMY.exec(s);
  if (m) return isoDate(Number(m[3]), Number(m[2]), Number(m[1]));

  m = ISO.exec(s);
  if (m) return isoDate(Number(m[1]), Number(m[2]), Number(m[3]));

  m = TEXT_MONTH.exec(fold(s));
  if (m) {
    const month = MONTHS[m[2] as string];
    if (month) return isoDate(Number(m[3]), month, Number(m[1]));
  }
  return undefined;
}

/** Regex source for a numeric date token in PDF text: `13.12.2026`, `13/12/26`. */
export const DATE_TOKEN = String.raw`\d{2}[./-]\d{2}[./-](?:\d{4}|\d{2})`;
