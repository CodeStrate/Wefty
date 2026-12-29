/**
 * Limits every harness reader shares, so transcripts and handoffs behave the same whichever
 * agent wrote the session. Most are tunable in App Settings except scan limits like MAX_FILES.
 */

/** What a transcript keeps, from Settings (each within its range in LIMIT_RANGES). */
export interface TranscriptLimits {
  entries: number;
  entryChars: number;
  resultChars: number;
}

export const LIMIT_RANGES: Record<
  keyof TranscriptLimits,
  { min: number; max: number; step: number; default: number }
> = {
  entries: { min: 1000, max: 50_000, step: 500, default: 3000 },
  entryChars: { min: 2000, max: 50_000, step: 500, default: 12_000 },
  resultChars: { min: 1000, max: 20_000, step: 500, default: 4000 },
};

/** A shared guard for limit keys */
export function isLimitKey(key: unknown): key is keyof TranscriptLimits {
  return typeof key === "string" && Object.hasOwn(LIMIT_RANGES, key);
}

/**
 * Any stored or requested value as a valid limit for `key`: a number within that limit's range, on
 * its step. Anything else (missing, NaN, text) becomes the default. Preferences run every limit
 * through this, so nothing outside the ranges above can reach a reader.
 */
export function normalizeLimit(key: keyof TranscriptLimits, value: unknown): number {
  const range = LIMIT_RANGES[key];
  if (!Number.isFinite(value)) return range.default;
  const rounded = Math.round((value as number) / range.step) * range.step;
  return Math.min(range.max, Math.max(range.min, rounded));
}

/** Every limit at its default, for code that reads a transcript outside Settings (and for tests). */
export const DEFAULT_LIMITS: TranscriptLimits = {
  entries: LIMIT_RANGES.entries.default,
  entryChars: LIMIT_RANGES.entryChars.default,
  resultChars: LIMIT_RANGES.resultChars.default,
};

/** Most files listed as touched by a session (in the library and in handoffs).
 * Shouldn't be tunable, its a scan time limit
 */
export const MAX_FILES_TOUCHED = 40;
