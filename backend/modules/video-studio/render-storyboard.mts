// Ghép storyboard theo từng cảnh thành MP4 cục bộ bằng pipeline Remotion + ffmpeg (không gọi API ngoài).
// node dist/render-storyboard.mjs --spec <spec.json> --ra <out.mp4>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

interface SpecScene {
  id: string;
  duration: number;
  narration: string;
  mediaType: 'image' | 'video' | 'none';
  mediaFile?: string;
  /** Clip do AI video tạo: lấy đúng độ dài clip thay vì kéo/lặp cho vừa `duration`. */
  fitClip?: boolean;
}

interface RenderSpec {
  projectId: string;
  createType?: 'product' | 'long' | 'standard';
  format: '9:16' | '1:1' | '16:9';
  transitionStyle?: 'auto' | 'fade' | 'slide' | 'wipe' | 'none';
  pauseSeconds?: number;
  language?: string;
  musicVolume?: number;
  includeSubtitles: boolean;
  logoFile?: string;
  scenes: SpecScene[];
}

const arg = Object.fromEntries(process.argv.slice(2).reduce<[string, string][]>((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1] ?? '']] : a), []));
if (!arg.spec || !arg.ra) { console.error('Cần --spec và --ra'); process.exit(1); }

const spec: RenderSpec = JSON.parse(fs.readFileSync(arg.spec, 'utf8'));
const REMOTION = path.join(path.dirname(createRequire(import.meta.url).resolve('@remotion/cli/package.json')), 'remotion-cli.js');
const log = (...x: unknown[]) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...x);

const probeDuration = (f: string) => Number(execFileSync(process.execPath, [REMOTION, 'ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim());
const ffmpeg = (...a: string[]) => execFileSync(process.execPath, [REMOTION, 'ffmpeg', '-y', '-v', 'error', ...a]);

fs.mkdirSync('public/assets', { recursive: true });
for (const f of fs.readdirSync('public/assets')) {
  if (f.startsWith('sb-')) fs.rmSync(path.join('public/assets', f), { force: true });
}

let logoRel = '';
if (spec.logoFile && fs.existsSync(spec.logoFile)) {
  const ext = path.extname(spec.logoFile) || '.png';
  const dest = `public/assets/sb-logo${ext}`;
  fs.copyFileSync(spec.logoFile, dest);
  logoRel = dest.replace(/^public\//, '');
}

log(`Chuẩn bị ${spec.scenes.length} cảnh (${spec.format})`);

const renderedScenes: { loi: string; nguon: string; hinh: string; am: string; giay: number; clipGiay?: number }[] = [];
for (let i = 0; i < spec.scenes.length; i++) {
  const sc = spec.scenes[i];
  let nguon: 'anh' | 'clip' | 'nen' = 'nen';
  let hinh = '';
  let clipGiay: number | undefined;
  if (sc.mediaFile && fs.existsSync(sc.mediaFile)) {
    const ext = path.extname(sc.mediaFile) || (sc.mediaType === 'video' ? '.mp4' : '.png');
    const dest = `public/assets/sb-media-${i}${ext}`;
    fs.copyFileSync(sc.mediaFile, dest);
    hinh = dest.replace(/^public\//, '');
    nguon = sc.mediaType === 'video' ? 'clip' : 'anh';
    if (nguon === 'clip') {
      try {
        const d = probeDuration(dest);
        if (Number.isFinite(d) && d > 0.2) clipGiay = Number(d.toFixed(2));
      } catch { /* ignore */ }
    }
  }
  const giay = sc.fitClip && clipGiay ? clipGiay : Math.max(0.4, Math.min(30, Number(sc.duration) || 3));
  const narration = (sc.narration || '').trim();
  renderedScenes.push({
    loi: narration,
    nguon,
    hinh,
    am: '',
    giay,
    ...(clipGiay ? { clipGiay } : {}),
  });
}

fs.writeFileSync('props.json', JSON.stringify({
  canh: renderedScenes,
  dinhDang: spec.format || '9:16',
  chenPhuDe: spec.includeSubtitles !== false,
  logo: logoRel || undefined,
  nghiGiay: typeof spec.pauseSeconds === 'number' ? spec.pauseSeconds : 0.25,
  kieuChuyen: spec.transitionStyle || 'auto',
}, null, 2));

const outPath = arg.ra;
const chromePath = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
].find((f) => fs.existsSync(f));

log('Render storyboard', outPath);
execFileSync(
  process.execPath,
  [REMOTION, 'render', 'src/index.ts', 'Reup', outPath, '--props=props.json', '--concurrency=4', ...(chromePath ? [`--browser-executable=${chromePath}`] : [])],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);

const tmpPath = outPath.replace(/\.mp4$/, '') + '.chuan.mp4';
ffmpeg('-i', outPath, '-vf', 'scale=out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-crf', '20', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tmpPath);
fs.renameSync(tmpPath, outPath);
fs.rmSync(arg.spec, { force: true });
log(`Xong ${outPath}: ${probeDuration(outPath).toFixed(1)}s`);
