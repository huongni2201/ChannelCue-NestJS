// Giọng VieNeu trên máy: danh sách, nghe thử, clone từ tệp ghi âm, giọng mặc định.
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLogger, errorMeta } from '../../infrastructure/logger.js';
import { runTool } from './run-tool.mjs';
import { DATA_ROOT, PUBLIC_DIR, jobs, resolveFfmpegCommand } from './service.mjs';

const log = createLogger('video-studio:voices');
const VOICES_DIR = path.join(DATA_ROOT, 'voices');
const SAVED_FILE = path.join(VOICES_DIR, 'saved.json');
const PREVIEW_DIR = path.join(PUBLIC_DIR, 'voice-preview');
const SPEAK_TIMEOUT_MS = 10 * 60_000;
const CLONE_TIMEOUT_MS = 3 * 60_000;
const WAV_RATE = 44_100;
const WAV_BYTES_PER_SECOND = WAV_RATE * 2;
const MIN_CLONE_SECONDS = 3;
/** VieNeu chỉ dùng 8 giây đầu của bản ghi âm. */
const MAX_CLONE_SECONDS = 8;
const GENDERS = ['Nam', 'Nữ'];
const REGIONS = ['Bắc', 'Trung', 'Nam'];
// Tên giọng có thể xuất hiện trong hướng dẫn dựng video.
const SAFE_NAME = /^[\p{L}\p{M}\p{N} ._-]{1,80}$/u;
const CLONE_NAME = /^\p{L}[\p{L}\p{M}\p{N} ._-]{0,39}$/u;

const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });

export interface Voice { name: string; description: string }
interface Clone extends Voice { file: string; sample?: string }
interface Saved { defaultVoice?: string; clones: Clone[]; clonesOnly?: boolean }
interface VoiceFile { presets?: Record<string, { description?: unknown; sample?: unknown }>; [key: string]: unknown }

export function vieneu() {
  const bin = path.resolve(process.env.VIENEU_RUST || path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'VieNeu-Rust', 'v0.2.8', 'vieneu.exe'));
  const home = path.resolve(process.env.VIENEU_HOME || path.dirname(bin));
  const models = path.join(home, 'models');
  const presets = path.join(models, 'voices_v3_turbo.json');
  const weights = path.join(models, 'vieneu-tts-v3-turbo', 'gguf', 'vieneu-v3-turbo-q8_0.gguf');
  const installed = [bin, presets, weights, path.join(models, 'sea_g2p.bin')].every((f) => fs.statSync(f, { throwIfNoEntry: false })?.isFile());
  return { bin, home, presets, installed };
}

const readVoices = () => JSON.parse(fs.readFileSync(vieneu().presets, 'utf8')) as VoiceFile;
const PROFILES = path.join(VOICES_DIR, 'profiles');

function profileFile({ file }: Clone) {
  if (!/^[a-zA-Z0-9_-]+\.wav$/.test(file)) throw fail('Tệp giọng clone không hợp lệ');
  return path.join(PROFILES, file.slice(0, -4) + '.json');
}

/** Ghi tệp tạm rồi đổi tên: lượt dựng đang đọc không bao giờ gặp tệp dở. */
function writeJson(file: string, data: unknown) {
  const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/** Giọng của bản VieNeu đang cài, gồm cả giọng clone; chưa cài thì rỗng. */
export function listVoices(): Voice[] {
  if (!vieneu().installed) return [];
  try {
    const { clones, clonesOnly } = readSaved();
    const custom = clones.filter((c) => SAFE_NAME.test(c.name) && fs.existsSync(profileFile(c)))
      .map(({ name, description }) => ({ name, description }));
    if (clonesOnly) return custom;
    // Khi mất hồ sơ phải báo khôi phục, không đọc nhầm bằng giọng gốc trùng tên.
    const reserved = new Set(clones.map((c) => c.name));
    const presets = Object.entries(readVoices().presets ?? {}).filter(([name]) => SAFE_NAME.test(name) && !reserved.has(name))
      .map(([name, v]) => ({ name, description: String(v?.description ?? '').trim().slice(0, 120) }));
    return [...presets, ...custom];
  } catch (e) {
    log.warn('Không đọc được danh sách giọng VieNeu', errorMeta(e));
    return [];
  }
}

/** Tệp hỏng thì báo lỗi, không coi là rỗng: lần ghi sau sẽ xoá mất danh sách giọng đã clone. */
function readSaved(): Saved {
  if (!fs.existsSync(SAVED_FILE)) return { clones: [] };
  const saved = JSON.parse(fs.readFileSync(SAVED_FILE, 'utf8')) as Partial<Saved>;
  return { ...saved, clones: saved.clones ?? [] };
}

function writeSaved(saved: Saved) {
  fs.mkdirSync(VOICES_DIR, { recursive: true });
  writeJson(SAVED_FILE, saved);
}

export function defaultVoice(voices = listVoices()): string {
  const { defaultVoice: chosen, clonesOnly } = readSaved();
  const has = (name?: string) => voices.some((v) => v.name === name);
  if (has(chosen)) return chosen!;
  const fallback = process.env.VIENEU_VOICE || 'Trúc Ly';
  // Giọng gốc có thể đã bị thay bằng giọng clone: không trả về tên không còn.
  return has(fallback) ? fallback : voices[0]?.name ?? (clonesOnly ? '' : fallback);
}

/** Giọng cho một video: để trống là giọng mặc định, tên lạ thì từ chối. */
export function pickVoice(value: unknown): string {
  const name = String(value ?? '').trim().slice(0, 80);
  const voices = listVoices();
  if (!name) {
    const chosen = defaultVoice(voices);
    if (!chosen) throw fail('Hãy tạo hoặc khôi phục giọng clone trước khi đọc lời');
    return chosen;
  }
  if (!voices.some((v) => v.name === name)) throw fail(`VieNeu trên máy không có giọng "${name}"`);
  return name;
}

/** Cho tab Giọng đọc: `clone` là giọng thêm từ app; `lost` là giọng clone mà bản VieNeu đang cài không còn. */
export function voiceLibrary() {
  const voices = listVoices();
  const { clones } = readSaved();
  const cloned = new Set(clones.map((c) => c.name));
  return {
    installed: vieneu().installed,
    defaultVoice: defaultVoice(voices),
    voices: voices.map((v) => ({ ...v, clone: cloned.has(v.name) })),
    lost: clones.filter((c) => !voices.some((v) => v.name === c.name)).map(({ name, description }) => ({ name, description })),
  };
}

const modelArgs = () => ['--home', vieneu().home, '--cpu', '--model', 'q8'];

/** Cùng tham số cho ứng dụng và hướng dẫn dựng bằng Antigravity. */
export function speechArgs(voice: string, input: string, out: string) {
  const { clones, clonesOnly } = readSaved();
  const clone = clones.find((c) => c.name === voice);
  if (clonesOnly && !clone) throw fail('Chỉ sử dụng giọng clone đã lưu');
  const source = clone ? ['--voice-file', profileFile(clone), '--clone-candidates', '1'] : ['--voice', voice];
  return ['speak', ...modelArgs(), ...source, '--file', input, '--out', out];
}

export async function speak(lines: { text: string; out: string }[], voice: string, dir: string, signal: AbortSignal) {
  assertInstalled();
  const file = path.join(dir, 'narration.txt');
  try {
    for (const { text, out } of lines) {
      signal.throwIfAborted();
      fs.writeFileSync(file, text, 'utf8');
      await runTool('VieNeu Rust Q8', vieneu().bin, speechArgs(voice, file, out), { signal, timeoutMs: SPEAK_TIMEOUT_MS });
      if (!fs.statSync(out, { throwIfNoEntry: false })?.size) throw new Error('VieNeu không tạo đủ giọng đọc');
    }
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/** Chỉ đưa WAV vào thư mục public của Remotion, giữ lời đọc trong thư mục tạm riêng. */
export async function speakStoryboard(voice: string, narration: string, out: string): Promise<boolean> {
  const text = narration.replace(/[*_#`~>|]/g, ' ').replace(/\p{Extended_Pictographic}/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return false;
  await inTurn((signal) => inTempDir((dir) => speak([{ text, out }], voice, dir, signal)));
  return true;
}

// Xếp hàng nghe thử và sửa hồ sơ giọng trong cùng tiến trình.
let queue: Promise<unknown> = Promise.resolve();
let stop = new AbortController();

function inTurn<T>(work: (signal: AbortSignal) => T | Promise<T>): Promise<T> {
  const { signal } = stop;
  const run = queue.then(() => {
    if (signal.aborted) throw fail('Đã dừng', 503);
    return work(signal);
  });
  queue = run.catch(() => {});
  return run;
}

/** Ứng dụng tắt: dừng tiến trình VieNeu đang chạy. */
export async function stopVoiceWork() {
  stop.abort();
  await queue;
  stop = new AbortController();
}

async function inTempDir<T>(work: (dir: string) => Promise<T>): Promise<T> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-voice-'));
  try { return await work(dir); } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); }
}

export function assertInstalled() {
  if (!vieneu().installed) throw fail('Thiếu VieNeu Rust Q8 hoặc mô hình. Kiểm tra VIENEU_RUST và VIENEU_HOME.');
}

export const previewFile = (id: string) => path.join(PREVIEW_DIR, `${id}.wav`);

// Câu mẫu khoảng 10 giây, viết hợp với tính cách và phong cách của từng giọng.
const NAME_SAMPLES: Record<string, string> = {
  'Adam bựa': 'Ê khoan, lướt gì mà lướt nhanh thế! Đứng lại xem cái này đã. Món này mà bỏ qua là tối nay về tiếc hùi hụi, lúc đó đừng có nhắn tin kêu mình nha.',
  'Thiền Tâm Đức': 'Giữa bộn bề công việc, hãy dành cho mình một phút lắng lại. Hít vào thật sâu, thở ra thật chậm, và để những điều dịu dàng tìm đến với bạn.',
};
const STYLE_SAMPLES: [string, string][] = [
  ['tin tức', 'Xin kính chào quý vị và các bạn. Trong bản tin hôm nay, cửa hàng chính thức công bố chương trình ưu đãi mới, áp dụng cho toàn bộ khách hàng từ nay đến hết tuần.'],
  ['kể chuyện', 'Bạn biết không, có một buổi chiều mưa, một cô chủ nhỏ đã quyết định thử làm điều chưa ai làm. Và chính từ hôm đó, mọi chuyện bắt đầu thay đổi. Câu chuyện ấy là thế này.'],
  ['đọc truyện', 'Ngày xửa ngày xưa, ở một thị trấn nhỏ bên dòng sông, có một tiệm hàng luôn sáng đèn. Người ta kể rằng, ai bước vào cũng mang về một niềm vui.'],
  ['tự nhiên', 'Chào bạn, hôm nay shop vừa về mẫu mới xinh lắm luôn. Mình đã dùng thử rồi, thấy rất ưng, nên muốn khoe với bạn ngay. Giá đang mềm lắm, ghé xem thử một chút nha!'],
];
export function sampleText({ name, description }: Voice): string {
  return NAME_SAMPLES[name] ?? (STYLE_SAMPLES.find(([style]) => description.includes(style)) ?? STYLE_SAMPLES[STYLE_SAMPLES.length - 1])[1];
}

function sampleOf(voice: string) {
  const clone = readSaved().clones.find((c) => c.name === voice);
  const preset = clone ?? readVoices().presets?.[voice];
  // Câu mẫu riêng của giọng (lưu cùng dữ liệu giọng) đứng trước câu theo phong cách.
  const text = typeof preset?.sample === 'string' && preset.sample
    ? preset.sample : sampleText(listVoices().find((v) => v.name === voice) ?? { name: voice, description: '' });
  // Khoá theo cả dữ liệu giọng: xoá rồi clone lại cùng tên không phát nhầm giọng cũ.
  const id = createHash('sha256').update(JSON.stringify(['rust-q8', voice, text, preset, clone && fs.readFileSync(profileFile(clone), 'utf8')])).digest('hex').slice(0, 40);
  return { id, text };
}

async function makeSample(voice: string, signal: AbortSignal): Promise<string> {
  const { id, text } = sampleOf(voice);
  if (fs.existsSync(previewFile(id))) return id;
  await inTempDir(async (dir) => {
    const out = path.join(dir, 'out.wav');
    await speak([{ text, out }], voice, dir, signal);
    fs.mkdirSync(PREVIEW_DIR, { recursive: true });
    const part = `${previewFile(id)}.part`;
    fs.copyFileSync(out, part);
    fs.renameSync(part, previewFile(id));
  });
  return id;
}

let warming: Promise<void> | undefined;

/** Tạo sẵn câu mẫu cho mọi giọng, mỗi lượt một giọng để việc người dùng bấm chen vào được. */
export function warmSamples(): Promise<void> {
  if (!vieneu().installed) return Promise.resolve();
  const { signal } = stop;
  return warming ??= (async () => {
    for (const { name } of listVoices()) {
      if (signal.aborted) break;
      try {
        if (!fs.existsSync(previewFile(sampleOf(name).id))) await inTurn((stopped) => makeSample(name, stopped));
      } catch (e) {
        log.warn('Không tạo được câu mẫu', errorMeta(e));
      }
    }
  })().finally(() => { warming = undefined; });
}

let latestPreview = new AbortController();

/** Trả mã tệp WAV câu mẫu của một giọng; chưa có thì tạo. Lượt mới bỏ lượt nghe thử trước, kể cả đang chờ. */
export async function previewVoice(body: any): Promise<string> {
  assertInstalled();
  const voice = pickVoice(body?.voice);
  latestPreview.abort();
  const mine = latestPreview = new AbortController();
  // Đã tạo sẵn thì trả ngay, không xếp hàng.
  const { id } = sampleOf(voice);
  if (fs.existsSync(previewFile(id))) return id;
  return inTurn(async (stopped) => {
    try {
      return await makeSample(voice, AbortSignal.any([stopped, mine.signal]));
    } catch (e) {
      throw mine.signal.aborted ? fail('Đã chuyển sang nghe thử giọng khác', 409) : e;
    }
  });
}

/** Hồ sơ Rust nằm cạnh bản ghi âm trong dữ liệu riêng, không sửa giọng tích hợp. */
async function enroll(clone: Clone, dir: string, signal: AbortSignal) {
  const out = path.join(dir, 'voice.json');
  const target = profileFile(clone);
  await runTool('VieNeu Rust Q8', vieneu().bin, [
    'clone', ...modelArgs(), '--ref', path.join(VOICES_DIR, clone.file), '--name', clone.name, '--save-voice', out,
  ], { signal, timeoutMs: CLONE_TIMEOUT_MS });
  const data: unknown = JSON.parse(fs.readFileSync(out, 'utf8'));
  if (!data || typeof data !== 'object' || !('speaker_emb' in data) || !('codes' in data)
    || !Array.isArray(data.speaker_emb) || data.speaker_emb.length !== 192 || !data.speaker_emb.every(Number.isFinite)
    || !Array.isArray(data.codes) || !data.codes.length
    || !data.codes.every((row: unknown) => Array.isArray(row) && row.length === 16 && row.every(Number.isInteger))) {
    throw new Error('VieNeu không đọc được giọng trong bản ghi âm');
  }
  fs.mkdirSync(PROFILES, { recursive: true });
  writeJson(target, data);
}

export interface CloneRequest { name: string | null; gender: string | null; region: string | null; rights: boolean }

/** Kiểm thông tin trước khi nhận tệp ghi âm. */
export function checkClone({ name, gender, region, rights }: CloneRequest): Voice {
  if (!rights) throw fail('Xác nhận bạn có quyền dùng giọng này trước');
  const clean = String(name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!CLONE_NAME.test(clean)) throw fail('Tên giọng bắt đầu bằng chữ, tối đa 40 ký tự, chỉ gồm chữ, số, dấu cách, chấm và gạch');
  if (!GENDERS.includes(gender ?? '') || !REGIONS.includes(region ?? '')) throw fail('Chọn giới tính và vùng miền của giọng');
  assertInstalled();
  assertNewName(clean);
  return { name: clean, description: `${gender} · ${region} · Giọng clone` };
}

function assertNewName(name: string) {
  const taken = [...listVoices(), ...readSaved().clones].some((v) => v.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'));
  if (taken) throw fail(`Đã có giọng "${name}", đặt tên khác`, 409);
}

export function cloneVoice(voice: Voice, upload: string): Promise<void> {
  return inTurn((signal) => inTempDir(async (dir) => {
    assertNewName(voice.name);
    const wav = path.join(dir, 'voice.wav');
    const { bin, prefixArgs } = resolveFfmpegCommand();
    try {
      await runTool('ffmpeg', bin, [
        ...prefixArgs, '-v', 'error', '-y', '-protocol_whitelist', 'file', '-i', upload, '-vn', '-af', 'silenceremove=start_periods=1:start_threshold=-45dB',
        '-t', String(MAX_CLONE_SECONDS), '-ac', '1', '-ar', String(WAV_RATE), '-c:a', 'pcm_s16le', wav,
      ], { signal, timeoutMs: CLONE_TIMEOUT_MS });
    } catch (e) {
      if (signal.aborted) throw e;
      log.warn('Không đọc được tệp ghi âm', errorMeta(e));
      throw fail('Không đọc được âm thanh trong tệp này');
    }
    if (fs.statSync(wav).size < MIN_CLONE_SECONDS * WAV_BYTES_PER_SECOND) throw fail(`Bản ghi âm cần ít nhất ${MIN_CLONE_SECONDS} giây có tiếng nói`);
    const clone: Clone = { ...voice, file: `${randomBytes(8).toString('hex')}.wav` };
    const kept = path.join(VOICES_DIR, clone.file);
    fs.mkdirSync(VOICES_DIR, { recursive: true });
    fs.copyFileSync(wav, kept);
    try {
      await enroll(clone, dir, signal);
      const saved = readSaved();
      writeSaved({ ...saved, clones: [...saved.clones, clone] });
    } catch (e) {
      fs.rmSync(profileFile(clone), { force: true });
      fs.rmSync(kept, { force: true });
      throw e;
    }
  }));
}

const findClone = (name: unknown) => {
  const clone = readSaved().clones.find((c) => c.name === name);
  if (!clone) throw fail('Đây không phải giọng clone thêm từ app', 404);
  return clone;
};

/** Khi thiếu hồ sơ Rust, tính lại từ bản ghi âm đã giữ. */
export function restoreVoice(name: unknown): Promise<void> {
  return inTurn((signal) => inTempDir(async (dir) => {
    assertInstalled();
    const clone = findClone(name);
    if (listVoices().some((v) => v.name === clone.name)) return;
    if (!fs.existsSync(path.join(VOICES_DIR, clone.file))) throw fail('Không còn bản ghi âm của giọng này, xoá rồi clone lại');
    await enroll(clone, dir, signal);
  }));
}

export function deleteVoice(name: string): Promise<void> {
  return inTurn(() => {
    const clone = findClone(name);
    if ([...jobs.values()].some((job) => job.mode === 'dung-ai' && (job.status === 'pending' || job.status === 'running'))) throw fail('Đang có video chờ dựng, chờ xong rồi xoá giọng', 409);
    const profile = profileFile(clone);
    const saved = readSaved();
    if (saved.defaultVoice === clone.name) delete saved.defaultVoice;
    writeSaved({ ...saved, clones: saved.clones.filter((c) => c.name !== clone.name) });
    fs.rmSync(profile, { force: true });
    fs.rmSync(path.join(VOICES_DIR, clone.file), { force: true });
  });
}

export function setDefaultVoice(name: unknown): Promise<void> {
  return inTurn(() => {
    if (typeof name !== 'string' || !name.trim()) throw fail('Chọn một giọng');
    writeSaved({ ...readSaved(), defaultVoice: pickVoice(name) });
  });
}
