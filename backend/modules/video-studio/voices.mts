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
// Tên giọng được ghép vào mã Python trong prompt: chỉ nhận chữ, số, dấu cách, . _ -
const SAFE_NAME = /^[\p{L}\p{M}\p{N} ._-]{1,80}$/u;
const CLONE_NAME = /^\p{L}[\p{L}\p{M}\p{N} ._-]{0,39}$/u;

const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });

export interface Voice { name: string; description: string }
interface Clone extends Voice { file: string; sample?: string }
interface Saved { defaultVoice?: string; clones: Clone[] }
interface VoiceFile { presets?: Record<string, { description?: unknown; sample?: unknown }>; [key: string]: unknown }

/** VieNeu cài trên máy; đổi chỗ cài thì đặt VIENEU_PYTHON, VIENEU_HF_HOME. */
export function vieneu() {
  const scratch = path.join(os.homedir(), '.gemini', 'antigravity', 'scratch');
  return {
    python: process.env.VIENEU_PYTHON || path.join(scratch, 'vieneu-env', 'Scripts', 'python.exe'),
    cache: process.env.VIENEU_HF_HOME || path.join(scratch, 'vieneu-cache'),
  };
}

// shortcut: chỉ dò theo thư mục venv của Windows; máy khác không có ô chọn và dùng giọng mặc định.
const voicesFile = () => path.join(path.dirname(path.dirname(vieneu().python)), 'Lib', 'site-packages', 'vieneu', 'assets', 'voices_v3_turbo.json');
const readVoices = () => JSON.parse(fs.readFileSync(voicesFile(), 'utf8')) as VoiceFile;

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
  if (!fs.existsSync(voicesFile())) return [];
  try {
    return Object.entries(readVoices().presets ?? {}).filter(([name]) => SAFE_NAME.test(name))
      .map(([name, v]) => ({ name, description: String(v?.description ?? '').trim().slice(0, 120) }));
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
  let chosen: string | undefined;
  try { chosen = readSaved().defaultVoice; } catch (e) { log.warn('Không đọc được giọng mặc định đã lưu', errorMeta(e)); }
  const has = (name?: string) => voices.some((v) => v.name === name);
  if (has(chosen)) return chosen!;
  const fallback = process.env.VIENEU_VOICE || 'Trúc Ly';
  // Giọng gốc có thể đã bị thay bằng giọng clone: không trả về tên không còn.
  return has(fallback) ? fallback : voices[0]?.name ?? fallback;
}

/** Giọng cho một video: để trống là giọng mặc định, tên lạ thì từ chối. */
export function pickVoice(value: unknown): string {
  const name = String(value ?? '').trim().slice(0, 80);
  const voices = listVoices();
  if (!name) return defaultVoice(voices);
  if (!voices.some((v) => v.name === name)) throw fail(`VieNeu trên máy không có giọng "${name}"`);
  return name;
}

/** Cho tab Giọng đọc: `clone` là giọng thêm từ app; `lost` là giọng clone mà bản VieNeu đang cài không còn. */
export function voiceLibrary() {
  const voices = listVoices();
  const { clones } = readSaved();
  const cloned = new Set(clones.map((c) => c.name));
  return {
    installed: fs.existsSync(vieneu().python),
    defaultVoice: defaultVoice(voices),
    voices: voices.map((v) => ({ ...v, clone: cloned.has(v.name) })),
    lost: clones.filter((c) => !voices.some((v) => v.name === c.name)).map(({ name, description }) => ({ name, description })),
  };
}

// Lời đọc vào bằng tệp JSON, không ghép vào mã hay dòng lệnh.
const SPEAK_SCRIPT = `import json, sys
from vieneu import Vieneu
tts = Vieneu()
for line in json.load(open(sys.argv[1], encoding="utf-8")):
    tts.save(tts.infer(text=line["text"], voice=sys.argv[2]), line["out"])
`;

const CLONE_SCRIPT = `import json, sys
from vieneu import Vieneu
emb, codes = Vieneu().encode_reference(sys.argv[1])
json.dump({"speaker_emb": [round(float(x), 6) for x in emb.reshape(-1)], "codes": codes.astype(int).tolist()}, open(sys.argv[2], "w"))
`;

function runVieneu(script: string, args: string[], signal: AbortSignal, timeoutMs: number) {
  const { python, cache } = vieneu();
  const head = /\.m?js$/.test(python) ? [] : ['-I', '-X', 'utf8', '-c', script];
  return runTool('VieNeu', python, [...head, ...args], { signal, timeoutMs, env: { ...process.env, HF_HOME: cache, HF_HUB_OFFLINE: '1' } });
}

export async function speak(lines: { text: string; out: string }[], voice: string, dir: string, signal: AbortSignal) {
  const file = path.join(dir, 'lines.json');
  fs.writeFileSync(file, JSON.stringify(lines));
  await runVieneu(SPEAK_SCRIPT, [file, voice], signal, SPEAK_TIMEOUT_MS);
  if (lines.some((line) => !fs.statSync(line.out, { throwIfNoEntry: false })?.size)) throw new Error('VieNeu không tạo đủ giọng đọc');
}

// Mỗi lượt VieNeu nặng máy và mọi lượt sửa chung một tệp giọng: chạy lần lượt.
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

function assertInstalled() {
  if (!fs.existsSync(vieneu().python) || !fs.existsSync(voicesFile())) throw fail('Máy chưa cài giọng đọc VieNeu');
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
  const preset = readVoices().presets?.[voice];
  // Câu mẫu riêng của giọng (lưu cùng dữ liệu giọng) đứng trước câu theo phong cách.
  const text = typeof preset?.sample === 'string' && preset.sample
    ? preset.sample : sampleText(listVoices().find((v) => v.name === voice) ?? { name: voice, description: '' });
  // Khoá theo cả dữ liệu giọng: xoá rồi clone lại cùng tên không phát nhầm giọng cũ.
  const id = createHash('sha256').update(JSON.stringify([voice, text, preset])).digest('hex').slice(0, 40);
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
  if (!fs.existsSync(vieneu().python)) return Promise.resolve();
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

/** Tính dữ liệu giọng từ bản ghi âm đã cắt rồi thêm vào tệp giọng của VieNeu. */
async function enroll({ name, description, file, sample }: Clone, dir: string, signal: AbortSignal) {
  const out = path.join(dir, 'voice.json');
  await runVieneu(CLONE_SCRIPT, [path.join(VOICES_DIR, file), out], signal, CLONE_TIMEOUT_MS);
  const { speaker_emb, codes } = JSON.parse(fs.readFileSync(out, 'utf8'));
  if (!Array.isArray(speaker_emb) || !speaker_emb.length || !speaker_emb.every(Number.isFinite) || !Array.isArray(codes)) throw new Error('VieNeu không đọc được giọng trong bản ghi âm');
  const data = readVoices();
  writeJson(voicesFile(), { ...data, presets: { ...data.presets, [name]: { description, gender: '', style: 'tu_nhien', sample, speaker_emb, codes } } });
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

/** Cài lại VieNeu làm mất giọng clone: tính lại từ bản ghi âm đã giữ. */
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
    if (fs.existsSync(voicesFile())) {
      const data = readVoices();
      const { [clone.name]: _gone, ...presets } = data.presets ?? {};
      writeJson(voicesFile(), { ...data, presets });
    }
    const { defaultVoice: chosen, clones } = readSaved();
    writeSaved({ ...(chosen && chosen !== clone.name ? { defaultVoice: chosen } : {}), clones: clones.filter((c) => c.name !== clone.name) });
    fs.rmSync(path.join(VOICES_DIR, clone.file), { force: true });
  });
}

export function setDefaultVoice(name: unknown): Promise<void> {
  return inTurn(() => {
    if (typeof name !== 'string' || !name.trim()) throw fail('Chọn một giọng');
    writeSaved({ ...readSaved(), defaultVoice: pickVoice(name) });
  });
}
