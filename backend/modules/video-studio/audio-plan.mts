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

export function sfxCues(scenes: { seconds: number }[], pauseSec: number, transitionSec = 1 / 3): number[] {
  if (scenes.length <= 1) return [];
  const cues: number[] = [];
  let cursor = 0;
  for (let i = 0; i < scenes.length - 1; i++) {
    cursor = Math.max(0, cursor + scenes[i].seconds + pauseSec - transitionSec);
    cues.push(cursor);
  }
  return cues;
}

const VIDEO_ENCODE_ARGS = [
  '-vf',
  'scale=out_range=tv:out_color_matrix=bt709,format=yuv420p',
  '-c:v',
  'libx264',
  '-profile:v',
  'high',
  '-crf',
  '20',
  '-color_range',
  'tv',
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
];

const AUDIO_ENCODE_ARGS = ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];

export interface FinalMixOptions {
  video: string;
  out: string;
  music?: string;
  musicVolume: number;
  sfx?: { file: string; at: number }[];
  /** false khi video dựng ra không có luồng âm thanh (không lời đọc, không tiếng clip) để làm nền cho ducking. */
  hasAudio?: boolean;
}

export function finalMixArgs(o: FinalMixOptions): string[] {
  const sfxList = (o.sfx || []).filter((item) => item.file && Number.isFinite(item.at));
  const hasMusic = !!o.music;
  const hasAudio = o.hasAudio !== false;
  if (!hasMusic && !sfxList.length) {
    return ['-i', o.video, ...VIDEO_ENCODE_ARGS, ...AUDIO_ENCODE_ARGS, o.out];
  }

  const inputArgs: string[] = ['-i', o.video];
  const filters: string[] = [];
  const mixLabels: string[] = [];
  let nextInput = 1;

  if (hasMusic && o.music) {
    const musicIdx = nextInput++;
    const vol = Math.min(1, Math.max(0, Number.isFinite(o.musicVolume) ? o.musicVolume : 0.25));
    inputArgs.push('-stream_loop', '-1', '-i', o.music);
    if (hasAudio) {
      filters.push('[0:a]asplit=2[voice][sc]');
      filters.push(`[${musicIdx}:a]volume=${vol}[bg]`);
      filters.push('[bg][sc]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=250[ducked]');
      mixLabels.push('[voice]', '[ducked]');
    } else {
      filters.push(`[${musicIdx}:a]volume=${vol}[bg]`);
      mixLabels.push('[bg]');
    }
  } else if (hasAudio) {
    mixLabels.push('[0:a]');
  }

  for (let i = 0; i < sfxList.length; i++) {
    const sfxIdx = nextInput++;
    const ms = Math.max(0, Math.round(sfxList[i].at * 1000));
    inputArgs.push('-i', sfxList[i].file);
    filters.push(`[${sfxIdx}:a]adelay=${ms}|${ms}[sfx${i}]`);
    mixLabels.push(`[sfx${i}]`);
  }

  filters.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=${hasAudio ? 'first' : 'longest'}:normalize=0[aout]`);

  return [
    ...inputArgs,
    '-filter_complex',
    filters.join(';'),
    '-map',
    '0:v:0',
    '-map',
    '[aout]',
    // Nhạc lặp vô hạn mà không có luồng tiếng làm mốc: lấy độ dài video làm chuẩn.
    ...(hasMusic && !hasAudio ? ['-shortest'] : []),
    ...VIDEO_ENCODE_ARGS,
    ...AUDIO_ENCODE_ARGS,
    o.out,
  ];
}
