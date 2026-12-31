// Ghép storyboard theo từng cảnh thành MP4 cục bộ bằng pipeline Remotion + ffmpeg (không gọi API ngoài).
// node dist/render-storyboard.mjs --spec <spec.json> --out <out.mp4>
import type { VideoAspect } from '../../../shared/video-jobs.js';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pickVoice, speakStoryboard } from './voices.mjs';
import { resolveFfmpegCommand } from './service.mjs';
import { finalMixArgs, keepTrimmed, sfxCues, silenceTrimArgs } from './audio-plan.mjs';

interface SpecScene {
  id: string;
  duration: number;
  narration: string;
  mediaType: 'image' | 'video' | 'none';
  mediaFile?: string;
  /** Clip do AI video tạo: lấy đúng độ dài clip thay vì kéo/lặp cho vừa `duration`. */
  fitClip?: boolean;
  /** Giọng đã thu sẵn cho cảnh (remix.mts dùng VieNeu); có thì không gọi TTS. */
  audioFile?: string;
  /** Giữ nguyên khung hình, không zoom: không xén watermark, chữ của video gốc. */
  still?: boolean;
}

interface RenderSpec {
  projectId: string;
  createType?: 'product' | 'long' | 'standard';
  format: VideoAspect;
  transitionStyle?: 'auto' | 'fade' | 'slide' | 'wipe' | 'none';
  pauseSeconds?: number;
  language?: string;
  musicVolume?: number;
  includeSubtitles: boolean;
  /** Đọc lời thoại bằng giọng TTS và lấy thời lượng thật của giọng làm nhịp cho cảnh. */
  voiceover?: boolean;
  /** Giữ âm thanh của clip ở cảnh không có giọng đọc. */
  keepClipAudio?: boolean;
  logoFile?: string;
  musicFile?: string;
  hookText?: string;
  /** Phóng độ phân giải xuất so với khung mặc định của composition. */
  scale?: number;
  scenes: SpecScene[];
}

const arg = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] ?? '']] : a), []));
if (!arg.spec || !arg.out) { console.error('Cần --spec và --out'); process.exit(1); }

const spec: RenderSpec = JSON.parse(fs.readFileSync(arg.spec, 'utf8'));
const REMOTION = path.join(path.dirname(createRequire(import.meta.url).resolve('@remotion/cli/package.json')), 'remotion-cli.js');
const log = (...x: unknown[]) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...x);

// Remotion tự chuyển về thư mục gốc dự án, nên đường dẫn đưa cho nó phải tuyệt đối.
const probeDuration = (f: string) => Number(execFileSync(process.execPath, [REMOTION, 'ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.resolve(f)], { windowsHide: true }).toString().trim());
const ffmpeg = (...a: string[]) => execFileSync(process.execPath, [REMOTION, 'ffmpeg', '-y', '-v', 'error', ...a], { windowsHide: true });

// Mỗi việc dựng có thư mục riêng public/jobs/<id>/ (tư liệu + props) nên không đụng nhau và không để rác dùng chung.
const jobId = path.basename(arg.out, '.mp4');
const jobRel = `jobs/${jobId}`;
// Cùng thư mục với PUBLIC_DIR của service; bản cài trỏ ra thư mục dữ liệu người dùng.
const publicDir = path.resolve(process.env.VIDEO_STUDIO_DATA || '.', 'public');
const jobDir = path.join(publicDir, jobRel);
const STALE_JOB_MS = 24 * 3600_000;
// Tệp có thể bị xoá trong lúc chờ hàng: dừng thay vì dựng thiếu.
const missing = [spec.logoFile, spec.musicFile, ...spec.scenes.flatMap((s) => [s.mediaFile, s.audioFile])].find((f) => f && !fs.existsSync(f));
if (missing) throw new Error(`Lỗi: thiếu tệp ${path.basename(missing)}`);
fs.mkdirSync(jobDir, { recursive: true });
// Hiệu ứng âm thanh đi kèm ứng dụng: chép sang thư mục public đang dùng.
if (publicDir !== path.resolve('public') && fs.existsSync('public/sfx')) fs.cpSync('public/sfx', path.join(publicDir, 'sfx'), { recursive: true });
// Việc còn sót khi ứng dụng sập giữa chừng: quá 24 giờ thì dọn.
for (const d of fs.readdirSync(path.join(publicDir, 'jobs'))) {
  const full = path.join(publicDir, 'jobs', d);
  if (d !== jobId && Date.now() - fs.statSync(full).mtimeMs > STALE_JOB_MS) fs.rmSync(full, { recursive: true, force: true });
}

let logoRel = '';
if (spec.logoFile) {
  const name = `sb-logo${path.extname(spec.logoFile) || '.png'}`;
  fs.copyFileSync(spec.logoFile, path.join(jobDir, name));
  logoRel = `${jobRel}/${name}`;
}

log(`Chuẩn bị ${spec.scenes.length} cảnh (${spec.format})`);

const VOICE_TAIL_SECONDS = 0.12;
const MAX_SCENE_SECONDS = 600; // đủ cho lời dài nhất buildRenderSpec nhận; thấp hơn sẽ cắt cụt giọng đọc
const voice = spec.voiceover && spec.scenes.some((sc) => !sc.audioFile && sc.narration?.trim()) ? pickVoice('') : undefined;

const renderedScenes: { narration: string; source: string; mediaPath: string; audioPath: string; seconds: number; clipSeconds?: number; still?: boolean }[] = [];
for (let i = 0; i < spec.scenes.length; i++) {
  const sc = spec.scenes[i];
  let source: 'image' | 'clip' | 'background' = 'background';
  let mediaPath = '';
  let clipSeconds: number | undefined;
  if (sc.mediaFile) {
    const name = `sb-media-${i}${path.extname(sc.mediaFile) || (sc.mediaType === 'video' ? '.mp4' : '.png')}`;
    const dest = path.join(jobDir, name);
    fs.copyFileSync(sc.mediaFile, dest);
    mediaPath = `${jobRel}/${name}`;
    source = sc.mediaType === 'video' ? 'clip' : 'image';
    if (source === 'clip') {
      try {
        const d = probeDuration(dest);
        if (Number.isFinite(d) && d > 0.2) clipSeconds = Number(d.toFixed(2));
      } catch { /* ignore */ }
    }
  }
  const narration = (sc.narration || '').trim();
  let seconds = sc.fitClip && clipSeconds ? clipSeconds : Math.max(0.4, Math.min(30, Number(sc.duration) || 3));
  let audioPath = '';
  if (sc.audioFile) {
    const voiceName = `sb-voice-${i}${path.extname(sc.audioFile)}`;
    fs.copyFileSync(sc.audioFile, path.join(jobDir, voiceName));
    audioPath = `${jobRel}/${voiceName}`;
    seconds = Math.min(MAX_SCENE_SECONDS, Number((probeDuration(path.join(jobDir, voiceName)) + VOICE_TAIL_SECONDS).toFixed(2)));
  } else if (voice && narration) {
    // Âm thanh trước: cảnh kéo dài đúng bằng giọng đọc (clip AI ngắn hơn thì để Reup lặp, dài hơn thì giữ nguyên clip).
    const voiceName = `sb-voice-${i}.wav`;
    const voicePath = path.join(jobDir, voiceName);
    if (await speakStoryboard(voice, narration, voicePath)) {
      const trimmedPath = path.join(jobDir, `sb-voice-${i}.trim.wav`);
      try {
        const origDur = probeDuration(voicePath);
        // ffmpeg của Remotion có thể thiếu bộ lọc silenceremove.
        const { bin, prefixArgs } = resolveFfmpegCommand();
        execFileSync(bin, [...prefixArgs, '-y', '-v', 'error', ...silenceTrimArgs(voicePath, trimmedPath)], { windowsHide: true });
        const trimDur = probeDuration(trimmedPath);
        if (keepTrimmed(origDur, trimDur)) {
          fs.renameSync(trimmedPath, voicePath);
        } else {
          fs.rmSync(trimmedPath, { force: true });
        }
      } catch (e) {
        fs.rmSync(trimmedPath, { force: true });
        log(`Cảnh ${i + 1}: cắt khoảng lặng lỗi, giữ giọng gốc:`, e instanceof Error ? e.message : e);
      }
      const d = probeDuration(voicePath);
      if (!Number.isFinite(d) || d <= 0) throw new Error(`Cảnh ${i + 1}: tệp giọng đọc Q8 không hợp lệ`);
      audioPath = `${jobRel}/${voiceName}`;
      seconds = Math.min(MAX_SCENE_SECONDS, Math.max(Number((d + VOICE_TAIL_SECONDS).toFixed(2)), sc.fitClip && clipSeconds ? clipSeconds : 0));
    }
  }
  renderedScenes.push({
    narration: narration,
    source,
    mediaPath,
    audioPath,
    seconds,
    ...(clipSeconds ? { clipSeconds } : {}),
    ...(sc.still ? { still: true } : {}),
  });
}

const propsFile = path.join(jobDir, 'props.json');
fs.writeFileSync(propsFile, JSON.stringify({
  scenes: renderedScenes,
  format: spec.format || '9:16',
  showSubtitles: spec.includeSubtitles !== false,
  logo: logoRel || undefined,
  pauseSeconds: typeof spec.pauseSeconds === 'number' ? spec.pauseSeconds : 0.25,
  transitionStyle: spec.transitionStyle || 'auto',
  keepClipAudio: spec.keepClipAudio !== false,
  ...(spec.hookText ? { hookText: spec.hookText } : {}),
}, null, 2));

const outPath = arg.out;
const chromePath = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
].find((f) => fs.existsSync(f));

log('Render storyboard', outPath);
execFileSync(
  process.execPath,
  [REMOTION, 'render', 'src/index.ts', 'Reup', outPath, `--props=${path.resolve(propsFile)}`, `--public-dir=${publicDir}`, '--concurrency=4', ...(spec.scale ? [`--scale=${spec.scale}`] : []), ...(chromePath ? [`--browser-executable=${chromePath}`] : [])],
  { stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true },
);

const tmpPath = outPath.replace(/\.mp4$/, '') + '.normalized.mp4';
const pauseSec = typeof spec.pauseSeconds === 'number' ? spec.pauseSeconds : 0.25;
const transitionSec = spec.transitionStyle === 'none' ? 0 : 1 / 3;
const whooshPath = path.join(publicDir, 'sfx', 'whoosh.mp3');
const sfx = fs.existsSync(whooshPath)
  ? sfxCues(renderedScenes, pauseSec, transitionSec).map((at) => ({ file: whooshPath, at }))
  : [];
const music = spec.musicFile;
const musicVolume = typeof spec.musicVolume === 'number' ? spec.musicVolume : 0.25;
// Đọc từ tệp đã dựng: tiếng có thể đến từ giọng đọc hoặc từ clip, mà clip cũng có thể câm.
const hasAudio = !!execFileSync(process.execPath, [REMOTION, 'ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', path.resolve(outPath)], { windowsHide: true }).toString().trim();
ffmpeg(...finalMixArgs({ video: outPath, out: tmpPath, music, musicVolume, sfx, hasAudio }));
fs.renameSync(tmpPath, outPath);
fs.rmSync(arg.spec, { force: true });
fs.rmSync(jobDir, { recursive: true, force: true });
log(`Xong ${outPath}: ${probeDuration(outPath).toFixed(1)}s`);
