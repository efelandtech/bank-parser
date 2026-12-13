function fnv1a(input: string, seed: number): number {
  let h = seed >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Short, stable, non-cryptographic hash (64 bits as 16 hex chars). Same in every runtime. */
export function stableHash(input: string): string {
  const a = fnv1a(input, 0x811c9dc5).toString(16).padStart(8, "0");
  const b = fnv1a(input, 0x9e3779b9).toString(16).padStart(8, "0");
  return a + b;
}
