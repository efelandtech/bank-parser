import type { Installment } from "../types.js";
import { fold } from "./text.js";

function make(current: number, total: number): Installment | undefined {
  return total > 1 && total <= 72 && current >= 1 && current <= total
    ? { current, total }
    : undefined;
}

/**
 * Reads installment info from an installment column ("2/6", "2 / 6", "2. taksit/6") or a
 * description ("... 2/6 TAKSIT", "TAKSIT 2/6", "(2/6)", "3. TAKSIT (6 TAKSIT)").
 * A bare "2/6" counts only when it is the whole value, so dates are not mistaken for it.
 */
export function parseInstallment(text: string, wholeValue = false): Installment | undefined {
  const s = fold(text);
  let m = /^(\d{1,2})\s*\.?\s*(?:taksit)?\s*\/\s*(\d{1,2})(?:\s*taksit)?$/.exec(s);
  if (wholeValue && m) return make(Number(m[1]), Number(m[2]));

  m =
    /(?<![\d./])(\d{1,2})\s*\/\s*(\d{1,2})\s*(?:\.\s*)?(?:taksit|tks|tkst)\b/.exec(s) ??
    /\b(?:taksit|tks|tkst)\.?\s*:?\s*(\d{1,2})\s*\/\s*(\d{1,2})(?![\d./])/.exec(s) ??
    /\((\d{1,2})\s*\/\s*(\d{1,2})\)/.exec(s);
  if (m) return make(Number(m[1]), Number(m[2]));

  m = /(\d{1,2})\s*\.\s*taksit\s*\(?\s*(\d{1,2})\s*taksit/.exec(s);
  return m ? make(Number(m[1]), Number(m[2])) : undefined;
}
