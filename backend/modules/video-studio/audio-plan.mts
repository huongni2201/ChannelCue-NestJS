export const SILENCE_DB = -45;

export function silenceTrimArgs(input: string, output: string): string[] {
  return [
    '-i',
    input,
    '-af',
    `silenceremove=start_periods=1:start_threshold=${SILENCE_DB}dB:stop_periods=-1:stop_threshold=${SILENCE_DB}dB:stop_duration=0.35`,
    output,
  ];
}

export function keepTrimmed(originalSec: number, trimmedSec: number): boolean {
  if (!Number.isFinite(originalSec) || originalSec <= 0) return false;
  if (!Number.isFinite(trimmedSec)) return false;
  return trimmedSec >= 0.3 && trimmedSec >= originalSec * 0.3;
}
