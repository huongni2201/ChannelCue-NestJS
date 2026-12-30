// Cầu nối Video Studio chạy cục bộ (127.0.0.1): nghiên cứu xu hướng, tạo storyboard/ảnh/video qua Browser AI và render MP4 cục bộ.
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import { type ChildProcess, spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { BACKEND_DIR, ROOT } from '../../infrastructure/store.js';
import { PORT } from '../../infrastructure/runtime.js';
import { RESEARCH_DIRECTIONS } from '../../../shared/research.js';
import { api } from './http.mjs';
import { askWebChatPrompt, getVideoEditor, getWebChatStatus, getWebMediaStatus, getWebVideoStatus, PLATFORMS } from './trend-research.mjs';

const require = createRequire(import.meta.url);
/** Folder of @remotion/cli wherever npm put it (workspace install hoists it to the repo root). */
const remotionCliDir = () => path.dirname(require.resolve('@remotion/cli/package.json'));

const APP_DIR = path.join(BACKEND_DIR, 'modules', 'video-studio');
// Bản đóng gói đặt VIDEO_STUDIO_DATA vào thư mục dữ liệu người dùng (thư mục cài đặt không ghi được).
const DATA_ROOT = process.env.VIDEO_STUDIO_DATA ? path.resolve(process.env.VIDEO_STUDIO_DATA) : APP_DIR;
const OUTPUT_DIR = path.join(DATA_ROOT, 'output');
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
const PRODUCTS_DIR = path.join(DATA_ROOT, 'products');
fs.mkdirSync(PRODUCTS_DIR, { recursive: true });
// Tư liệu tạm của mỗi lượt dựng: nằm cạnh dữ liệu, không nằm trong thư mục cài đặt.
const PUBLIC_DIR = path.join(DATA_ROOT, 'public');

/** Việc kết thúc (xong, lỗi hay dừng) thì bỏ tệp spec và thư mục tư liệu của nó. */
function removeJobFiles(id: string, specFile: string) {
  fs.rmSync(specFile, { force: true });
  fs.rmSync(path.join(PUBLIC_DIR, 'jobs', id), { recursive: true, force: true });
}
const ALLOWED_ORIGINS = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export const state = { isRunning: false, stopping: false };
const jobs = new Map();       // id → { status, logs[], file, error, mode, createdAt, description }
const queue: { id: string; parameters: { specFile: string } }[] = [];             // mỗi việc có public/jobs/<id>/ riêng; vẫn chạy lần lượt vì Remotion đã dùng hết CPU
const processes = new Map<string, ChildProcess>();  // id → tiến trình dựng đang chạy, để nút Dừng giết được

function capabilities() {
  const hasGeminiKey = !!process.env.GEMINI_API_KEY?.trim();
  const hasBrowserAi = getWebChatStatus().ready;
  const hasBrowserImage = getWebMediaStatus().ready;
  const hasBrowserVideo = getWebVideoStatus().ready;
  return {
    scriptAI: hasGeminiKey || hasBrowserAi,
    aiImage: hasBrowserImage,
    videoAi: hasBrowserVideo,
    videoEdit: !!getVideoEditor(),
    exportVideo: true,
  };
}

function imageToDataUrl(filePath: string) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  return `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
}

function stripTrailingCommasOutsideStrings(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; out += ch; continue; }
    if (ch === ',') {
      let j = i + 1;
      while (j < raw.length && /\s/.test(raw[j])) j++;
      if (raw[j] === '}' || raw[j] === ']') continue;
    }
    out += ch;
  }
  return out;
}

function tryParseJsonValue(raw: string): unknown | undefined {
  const cleaned = raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  try { return JSON.parse(cleaned); } catch { /* retry without trailing commas */ }
  try { return JSON.parse(stripTrailingCommasOutsideStrings(cleaned)); } catch { return undefined; }
}

function scanBalancedJsonCandidates(text: string): string[] {
  const candidates: string[] = [];
  for (let i = 0; i < text.length; i++) {
    const open = text[i];
    if (open !== '{' && open !== '[') continue;
    const close = open === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let j = i; j < text.length; j++) {
      const ch = text[j];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') { inString = true; continue; }
      if (ch === open) depth++;
      else if (ch === close) {
        depth--;
        if (depth === 0) {
          candidates.push(text.slice(i, j + 1));
          i = j;
          break;
        }
      }
    }
  }
  return candidates;
}

function normalizeParsedObject(value: unknown): Record<string, any> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
    return { scenes: value };
  }
  return null;
}

function extractJsonObject(text: string) {
  const normalized = String(text || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!normalized) throw new Error('AI không trả về dữ liệu JSON hợp lệ');

  // 1. Ưu tiên khối code ```json ... ``` (bao gồm output từ Gemini Web).
  const fenced = [...normalized.matchAll(/```(json)?\s*([\s\S]*?)```/gi)];
  const orderedFenced = [
    ...fenced.filter((m) => !!m[1]),
    ...fenced.filter((m) => !m[1]),
  ];
  for (const m of orderedFenced) {
    const parsed = normalizeParsedObject(tryParseJsonValue(m[2] || ''));
    if (parsed) return parsed;
  }

  // 2. Trường hợp thẻ JSON của Gemini Web (tiêu đề "JSON" ở đầu, chú thích "Sử dụng mã một cách thận trọng." ở cuối).
  const strippedCard = normalized
    .replace(/^(?:json|copy(?:\s+code)?|sao\s+chép(?:\s+mã)?|tải\s+xuống|download)\s*\r?\n+/gi, '')
    .replace(/\r?\n+(?:sử dụng mã một cách thận trọng\.?|use code with caution\.?|tìm hiểu thêm\.?|learn more\.?)\s*$/gi, '')
    .trim();
  const direct = normalizeParsedObject(tryParseJsonValue(strippedCard));
  if (direct) return direct;

  // 3. Quét các khối {...} / [...] cân bằng ngoặc (bỏ qua dấu ngoặc bên trong chuỗi string).
  const candidates = scanBalancedJsonCandidates(strippedCard).sort((a, b) => b.length - a.length);
  for (const cand of candidates) {
    const parsed = normalizeParsedObject(tryParseJsonValue(cand));
    if (parsed) return parsed;
  }

  throw new Error('AI không trả về dữ liệu JSON hợp lệ');
}

import { recordAiUsage } from "../../infrastructure/ai-usage.js";
import { recordCall, withTrace } from '../../infrastructure/ai-trace/index.js';

async function askAiJson(systemPrompt: string, userPrompt: string, imageFiles: string[] = []) {
  const validImages = imageFiles.filter((f) => f && fs.existsSync(f)).slice(0, 4);
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    const userContent = validImages.length
      ? [
          { type: 'text', text: userPrompt },
          ...validImages.map((f) => ({ type: 'image_url', image_url: { url: imageToDataUrl(f) } })),
        ]
      : userPrompt;
    await recordAiUsage('video-studio', 'Gemini API', 'gemini-3.8-flash', 'api_calls', 1);
    const body = {
      model: 'gemini-3.8-flash',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
    };
    const data = await recordCall<any>({
      botId: 'video-studio', source: 'video-studio.ai-json', purpose: 'ai-json', provider: 'Gemini API', model: body.model, captureBoundary: 'gemini-api-body',
      request: () => body, parameters: { images: validImages.length },
      segments: () => [
        { category: 'system', role: 'system', sourceType: 'video-studio.system', content: systemPrompt },
        { category: 'user_message', role: 'user', sourceType: 'video-studio.request', content: userPrompt },
      ],
      describe: (j) => ({
        response: j, parsed: String(j?.choices?.[0]?.message?.content || ''), finishReason: j?.choices?.[0]?.finish_reason ?? null, model: j?.model ?? null,
        usage: j?.usage ? { inputTokens: j.usage.prompt_tokens ?? null, outputTokens: j.usage.completion_tokens ?? null, totalTokens: j.usage.total_tokens ?? null } : null,
      }),
    }, async () => {
      const { status, data: answer } = await api.post('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', body, { headers: { Authorization: `Bearer ${geminiKey}` }, timeout: 120_000 });
      if (status >= 300) throw new Error(`Gemini API lỗi HTTP ${status}`);
      return answer;
    });
    if (data?.usage) await recordAiUsage('video-studio','Gemini API','gemini-3.8-flash','tokens',Number(data.usage.prompt_tokens || 0)+Number(data.usage.completion_tokens || 0));
    return extractJsonObject(String(data?.choices?.[0]?.message?.content || ''));
  }
  const webReply = await askWebChatPrompt(`${systemPrompt}\n\n${userPrompt}\n\nChỉ trả về DUY NHẤT một JSON object hợp lệ, không kèm giải thích.`, { timeoutMs: 180_000, files: validImages });
  if (webReply?.text) return extractJsonObject(webReply.text);
  throw new Error('Cần cấu hình AI hoặc đặt GEMINI_API_KEY');
}

/**
 * Hỏi AI lấy JSON. Có `schema` thì kiểm tra cấu trúc; sai thì hỏi lại đúng 1 lần kèm lý do để AI tự sửa.
 * (Mỗi lần hỏi lại là thêm một lượt Browser AI, nên chỉ thử lại một lần.)
 */
function callAiJson(systemPrompt: string, userPrompt: string, imageFiles: string[] = [], schema?: z.ZodType<Record<string, any>>): Promise<Record<string, any>> {
  // Lượt hỏi lại do sai cấu trúc nằm chung một trace với lượt đầu.
  return withTrace({ botId: 'video-studio', source: 'video-studio.ai-json', executionType: 'ai-json' }, () => askValidJson(systemPrompt, userPrompt, imageFiles, schema));
}

async function askValidJson(systemPrompt: string, userPrompt: string, imageFiles: string[], schema?: z.ZodType<Record<string, any>>): Promise<Record<string, any>> {
  const first = await askAiJson(systemPrompt, userPrompt, imageFiles);
  if (!schema) return first;
  const ok = schema.safeParse(first);
  if (ok.success) return ok.data;
  const describe = (e: z.ZodError) => e.issues.map((i) => `${i.path.join('.') || '(gốc)'}: ${i.message}`).join('; ');
  const issues = describe(ok.error);
  const second = await askAiJson(
    systemPrompt,
    `${userPrompt}\n\nJSON bạn trả trước đó chưa đúng cấu trúc (${issues}). JSON cũ:\n${JSON.stringify(first).slice(0, 6000)}\nHãy trả lại DUY NHẤT một JSON đầy đủ, đúng cấu trúc đã yêu cầu.`,
    imageFiles,
  );
  const again = schema.safeParse(second);
  if (again.success) return again.data;
  throw new Error(`AI trả JSON sai cấu trúc: ${describe(again.error)}`);
}

/** Văn bản AI có thể trả dạng chuỗi hoặc mảng dòng. */
const textField = z.union([z.string(), z.array(z.string()).transform((lines) => lines.join('\n'))]).nullish().transform((v) => v ?? '');

export const scriptSchema = z.object({ hook: textField, body: textField, cta: textField })
  .refine((s) => s.hook.trim() || s.body.trim(), 'thiếu hook hoặc body');

export const scenesSchema = z.object({
  scenes: z.array(z.object({ narration: z.string().nullish(), visualPrompt: z.string().nullish() }).passthrough())
    .min(1, 'scenes cần ít nhất 1 cảnh')
    .refine((a) => a.some((s) => s.narration?.trim() || s.visualPrompt?.trim()), 'mọi cảnh đều thiếu narration và visualPrompt'),
}).passthrough();

function resolveFfmpegCommand(): { bin: string; prefixArgs: string[] } {
  try {
    const staticPath = require('ffmpeg-static');
    if (typeof staticPath === 'string' && fs.existsSync(staticPath)) {
      return { bin: staticPath, prefixArgs: [] };
    }
  } catch { /* fallback */ }
  const rootStatic = path.join(ROOT, 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  if (fs.existsSync(rootStatic)) return { bin: rootStatic, prefixArgs: [] };
  try {
    const remotionDir = path.dirname(remotionCliDir());
    const comp = fs.readdirSync(remotionDir).find((d) => d.startsWith('compositor-'));
    if (comp) {
      const compFfmpeg = path.join(remotionDir, comp, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
      if (fs.existsSync(compFfmpeg)) return { bin: compFfmpeg, prefixArgs: [] };
    }
  } catch { /* fallback */ }
  return { bin: process.execPath, prefixArgs: [path.join(remotionCliDir(), 'remotion-cli.js'), 'ffmpeg'] };
}

async function sliceGrid(
  inputImagePath: string,
  outDir: string,
  prefix: string,
  gridSize: 2 | 3 | 4 | 5 = 4,
  trimBorder = false,
): Promise<{ index: number; row: number; col: number; fileName: string }[]> {
  const { bin, prefixArgs } = resolveFfmpegCommand();
  const stat = fs.statSync(inputImagePath);
  const useInset = trimBorder && stat.size > 4096;
  const total = gridSize * gridSize;
  const splitLabels = Array.from({ length: total }, (_, i) => `[s${i}]`).join('');
  const filters = [`[0:v]split=${total}${splitLabels}`];
  const outputs: { index: number; row: number; col: number; fileName: string; fullPath: string }[] = [];
  const mapArgs: string[] = [];

  for (let i = 0; i < total; i++) {
    const row = Math.floor(i / gridSize);
    const col = i % gridSize;
    const fileName = `${prefix}-t${String(i).padStart(2, '0')}.png`;
    const fullPath = path.join(outDir, fileName);
    const cropExpr = useInset
      ? `crop=trunc(iw/${gridSize}*0.98):trunc(ih/${gridSize}*0.98):trunc(${col}*iw/${gridSize}+iw/${gridSize}*0.01):trunc(${row}*ih/${gridSize}+ih/${gridSize}*0.01)`
      : `crop=trunc(iw/${gridSize}):trunc(ih/${gridSize}):${col}*trunc(iw/${gridSize}):${row}*trunc(ih/${gridSize})`;
    filters.push(`[s${i}]${cropExpr}[c${i}]`);
    mapArgs.push('-map', `[c${i}]`, '-frames:v', '1', fullPath);
    outputs.push({ index: i, row, col, fileName, fullPath });
  }

  // Bất đồng bộ: ffmpeg chạy lâu không được chặn server (bot chat chung tiến trình).
  await promisify(execFile)(bin, [...prefixArgs, '-y', '-v', 'error', '-i', inputImagePath, '-filter_complex', filters.join(';'), ...mapArgs], { timeout: 60_000, windowsHide: true });
  return outputs.map(({ index, row, col, fileName }) => ({ index, row, col, fileName }));
}

/** POSIX: giết cả nhóm tiến trình. Windows: giết tiến trình dựng thì job object của nó kéo theo ffmpeg/Chrome. */
function killRender(child: ChildProcess) {
  if (process.platform !== 'win32' && child.pid) {
    try { process.kill(-child.pid, 'SIGTERM'); return; } catch { /* nhóm đã thoát */ }
  }
  child.kill('SIGTERM');
}

/** Tắt ứng dụng: bỏ việc đang chờ, giết việc đang chạy và chờ (có hạn) cho nó đóng. */
async function stopRenders(timeoutMs = 5000) {
  state.stopping = true;
  queue.length = 0;
  await Promise.all([...processes.values()].map((child) => new Promise<void>((done) => {
    const timer = setTimeout(done, timeoutMs);
    child.once('close', () => { clearTimeout(timer); done(); });
    killRender(child);
  })));
}

function runNext() {
  if (state.isRunning || state.stopping || !queue.length) return;
  state.isRunning = true;
  const item = queue.shift()!;
  const { id, parameters: params } = item;
  const job = jobs.get(id); job.status = 'running';
  const file = path.join(OUTPUT_DIR, `${id}.mp4`);
  const args = [path.join(import.meta.dirname, 'render-storyboard.mjs'), '--spec', String(params.specFile), '--out', file];
  // Windows: không tách tiến trình để nó chết cùng ứng dụng kể cả khi ứng dụng sập. POSIX: tách để giết được cả nhóm.
  const child = spawn(process.execPath, args, { cwd: APP_DIR, env: { ...process.env }, detached: process.platform !== 'win32', windowsHide: true });
  processes.set(id, child);
  const appendLog = (b: Buffer | string) => {
    for (const d of b.toString().split('\n')) {
      if (!d.trim() || /^\s+at /.test(d)) continue;
      job.logs.push(d);
      const warning = /CẢNH BÁO: (.+)/.exec(d)?.[1].trim();
      if (warning) (job.warning ||= []).push(warning);
    }
    job.logs = job.logs.slice(-60);
  };
  child.stdout?.on('data', appendLog); child.stderr?.on('data', appendLog);
  // Hệ điều hành từ chối tạo tiến trình: 'close' vẫn chạy sau đó và đánh dấu việc lỗi.
  child.on('error', (e) => appendLog(`Error: ${e.message}`));
  child.on('close', (exitCode) => {
    processes.delete(id);
    removeJobFiles(id, String(params.specFile));
    if (job.status === 'stopped') { state.isRunning = false; return runNext(); }
    if (exitCode === 0 && fs.existsSync(file)) { job.status = 'completed'; job.file = `/files/${id}.mp4`; }
    else { job.status = 'error'; job.error = job.logs.filter((d: string) => /lỗi|Error/i.test(d)).pop() || `Dừng với mã ${exitCode}`; }
    state.isRunning = false; runNext();
  });
}

function checkSearchQuery(t: Record<string, unknown>) {
  if (t.platform != null && !(Array.isArray(t.platform) && t.platform.length && t.platform.length <= Object.keys(PLATFORMS).length && t.platform.every((n) => Object.hasOwn(PLATFORMS, String(n))))) return 'Nền tảng không hợp lệ';
  if (t.direction != null && !(RESEARCH_DIRECTIONS as readonly string[]).includes(String(t.direction))) return 'Hướng không hợp lệ';
  if (t.frame != null && ![3, 7, 30, 90, 365].includes(Number(t.frame))) return 'Khung ngày không hợp lệ';
  if (t.duration != null && !['all', 'short', 'medium', 'length'].includes(String(t.duration))) return 'Độ dài không hợp lệ';
  for (const k of ['keywords', 'region', 'competitors', 'brand']) {
    if (t[k] != null && (typeof t[k] !== 'string' || (t[k] as string).startsWith('-') || (t[k] as string).length > 500)) return `Giá trị ${k} không hợp lệ`;
  }
  if (t.documents != null && (typeof t.documents !== 'string' || (t.documents as string).length > 6000)) return 'Tài liệu quá dài (tối đa 6.000 ký tự)';
  return '';
}

const respond = (res: import("node:http").ServerResponse, status: number, json: unknown, cors: Record<string, string>) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...cors }); res.end(JSON.stringify(json)); };

export {
  PORT, OUTPUT_DIR, PRODUCTS_DIR, ALLOWED_ORIGINS, jobs, queue, processes, runNext, killRender, stopRenders, resolveFfmpegCommand,
  checkSearchQuery, respond, capabilities, callAiJson, extractJsonObject, sliceGrid, PUBLIC_DIR, DATA_ROOT, APP_DIR, removeJobFiles,
};
