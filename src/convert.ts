// JSON <-> JDogo with token counts. Uses the published jdogo package (the same encoder as the proxy) and the
// o200k tokenizer (GPT-4o, GPT-4.1, o-series), so the numbers match the playground and the benchmarks.
import { decode, encode } from 'jdogo';
import { Tiktoken } from 'js-tiktoken/lite';
import o200k from 'js-tiktoken/ranks/o200k_base';

let enc: Tiktoken | undefined;
export function tokens(text: string): number {
  enc ??= new Tiktoken(o200k);
  return enc.encode(text).length;
}

/** Parse JSON, or JSON Lines (one value per line) into a list. */
export function parseJsonOrLines(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length > 1) {
      try { return lines.map((l) => JSON.parse(l)); } catch { /* report the JSON error below */ }
    }
    throw new Error(`Not valid JSON: ${(e as Error).message}`);
  }
}

export interface Conversion { text: string; jsonTokens: number; jdogoTokens: number; saving: number; exact: boolean }

/** JSON text to JDogo, checked: the result must decode back to the same value. */
export function toJDogo(jsonText: string, mode: 'readable' | 'compact' = 'readable'): Conversion {
  const value = parseJsonOrLines(jsonText);
  const text = encode(value, { mode });
  const exact = JSON.stringify(decode(text)) === JSON.stringify(value);
  const jsonTokens = tokens(JSON.stringify(value));
  const jdogoTokens = tokens(text);
  return { text, jsonTokens, jdogoTokens, saving: jsonTokens ? 1 - jdogoTokens / jsonTokens : 0, exact };
}

export function toJson(jdogoText: string): string {
  return JSON.stringify(decode(jdogoText), null, 2) + '\n';
}

/** The status bar figure: tokens as minified JSON and as JDogo, without keeping the encoded text. */
export function measure(jsonText: string, mode: 'readable' | 'compact' = 'readable'): { jsonTokens: number; jdogoTokens: number; saving: number } {
  const c = toJDogo(jsonText, mode);
  return { jsonTokens: c.jsonTokens, jdogoTokens: c.jdogoTokens, saving: c.saving };
}

export const pct = (x: number) => `${x >= 0 ? '−' : '+'}${Math.abs(Math.round(x * 1000) / 10)}%`;
