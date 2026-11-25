// Cầu nối Video Studio chạy cục bộ (127.0.0.1): nghiên cứu xu hướng, tạo storyboard/ảnh/video qua Browser AI và render MP4 cục bộ.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { api } from './http.mjs';
import { askWebChatPrompt, getWebChatStatus, getWebMediaStatus, getWebVideoStatus, PLATFORMS } from './trend-research.mjs';

const require = createRequire(import.meta.url);
/** Folder of @remotion/cli wherever npm put it (workspace install hoists it to the repo root). */
const remotionCliDir = () => path.dirname(require.resolve('@remotion/cli/package.json'));

const PORT = Number(process.env.CONG || 8791);
const APP_DIR = path.resolve(import.meta.dirname, '..');
/** Giao diện đã build do frontend/ tạo ra (studio.html, studio.js, studio.css); video-studio chỉ đọc. */
const FRONTEND_BUILD = path.resolve(APP_DIR, '..', '..', 'frontend', 'build');
const OUTPUT_DIR = path.join(APP_DIR, 'output');
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
const PRODUCTS_DIR = path.join(APP_DIR, 'products');
const ALLOWED_ORIGINS = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export const state = { isRunning: false };
const jobs = new Map();       // id → { trangThai, nhatKy[], tep, loi, cheDo, taoLuc, moTa }
const queue = [];             // render-storyboard.mjs dùng chung public/ nên chạy lần lượt
const processes = new Map();  // id → tiến trình dựng đang chạy, để nút Dừng giết được

function capabilities() {
  const hasGeminiKey = !!process.env.GEMINI_API_KEY?.trim();
  const hasBrowserAi = getWebChatStatus().ready;
  const hasBrowserImage = getWebMediaStatus().ready;
  const hasBrowserVideo = getWebVideoStatus().ready;
  return {
    aiKichBan: hasGeminiKey || hasBrowserAi,
    anhAi: hasBrowserImage,
    videoAi: hasBrowserVideo,
    xuatVideo: true,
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

async function callAiJson(systemPrompt: string, userPrompt: string, imageFiles: string[] = []) {
  const validImages = imageFiles.filter((f) => f && fs.existsSync(f)).slice(0, 4);
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey) {
    const userContent = validImages.length
      ? [
          { type: 'text', text: userPrompt },
          ...validImages.map((f) => ({ type: 'image_url', image_url: { url: imageToDataUrl(f) } })),
        ]
      : userPrompt;
    const { status, data } = await api.post('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', {
      model: 'gemini-3.8-flash',
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
    }, { headers: { Authorization: `Bearer ${geminiKey}` }, timeout: 120_000 });
    if (status >= 300) throw new Error(`Gemini API lỗi HTTP ${status}`);
    return extractJsonObject(String(data?.choices?.[0]?.message?.content || ''));
  }
  const webReply = await askWebChatPrompt(`${systemPrompt}\n\n${userPrompt}\n\nChỉ trả về DUY NHẤT một JSON object hợp lệ, không kèm giải thích.`, { timeoutMs: 180_000, files: validImages });
  if (webReply?.text) return extractJsonObject(webReply.text);
  throw new Error('Chưa cấu hình AI trình duyệt ở Cài đặt (hoặc đặt GEMINI_API_KEY)');
}

function resolveFfmpegCommand(): { bin: string; prefixArgs: string[] } {
  try {
    const staticPath = require('ffmpeg-static');
    if (typeof staticPath === 'string' && fs.existsSync(staticPath)) {
      return { bin: staticPath, prefixArgs: [] };
    }
  } catch { /* fallback */ }
  const rootStatic = path.resolve(APP_DIR, '..', '..', 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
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

function sliceGrid(
  inputImagePath: string,
  outDir: string,
  prefix: string,
  gridSize: 3 | 4 | 5 = 4,
  trimBorder = false,
): { index: number; row: number; col: number; fileName: string }[] {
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

  execFileSync(bin, [...prefixArgs, '-y', '-v', 'error', '-i', inputImagePath, '-filter_complex', filters.join(';'), ...mapArgs], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  return outputs.map(({ index, row, col, fileName }) => ({ index, row, col, fileName }));
}

function sliceGrid4x4(inputImagePath: string, outDir: string, prefix: string, trimBorder = false): { index: number; row: number; col: number; fileName: string }[] {
  return sliceGrid(inputImagePath, outDir, prefix, 4, trimBorder);
}

function runNext() {
  if (state.isRunning || !queue.length) return;
  state.isRunning = true;
  const item = queue.shift();
  const { id, thamSo: params } = item;
  const job = jobs.get(id); job.trangThai = 'dang-chay';
  const file = path.join(OUTPUT_DIR, `${id}.mp4`);
  const args = [path.join(import.meta.dirname, 'render-storyboard.mjs'), '--spec', String(params.specFile), '--ra', file];
  const child = spawn(process.execPath, args, { cwd: APP_DIR, env: { ...process.env }, detached: true });
  processes.set(id, child);
  const appendLog = (b) => { for (const d of b.toString().split('\n')) if (d.trim() && !/^\s+at /.test(d)) job.nhatKy.push(d); job.nhatKy = job.nhatKy.slice(-60); };
  child.stdout.on('data', appendLog); child.stderr.on('data', appendLog);
  child.on('close', (exitCode) => {
    processes.delete(id);
    if (job.trangThai === 'da-dung') { state.isRunning = false; return runNext(); }
    if (exitCode === 0 && fs.existsSync(file)) { job.trangThai = 'xong'; job.tep = `/files/${id}.mp4`; }
    else { job.trangThai = 'loi'; job.loi = job.nhatKy.filter((d) => /lỗi|Error/i.test(d)).pop() || `Dừng với mã ${exitCode}`; }
    state.isRunning = false; runNext();
  });
}

function checkSearchQuery(t: Record<string, unknown>) {
  if (t.nen != null && !(Array.isArray(t.nen) && t.nen.length && t.nen.length <= Object.keys(PLATFORMS).length && t.nen.every((n) => Object.hasOwn(PLATFORMS, String(n))))) return 'Nền tảng không hợp lệ';
  if (t.huong != null && !['top', 'trend', 'tai-lieu'].includes(String(t.huong))) return 'Hướng không hợp lệ';
  if (t.khung != null && ![7, 30, 90, 365].includes(Number(t.khung))) return 'Khung ngày không hợp lệ';
  if (t.doDai != null && !['all', 'ngan', 'vua', 'dai'].includes(String(t.doDai))) return 'Độ dài không hợp lệ';
  for (const k of ['tuKhoa', 'khuVuc', 'doiThu', 'thuongHieu']) {
    if (t[k] != null && (typeof t[k] !== 'string' || (t[k] as string).startsWith('-') || (t[k] as string).length > 500)) return `Giá trị ${k} không hợp lệ`;
  }
  if (t.taiLieu != null && (typeof t.taiLieu !== 'string' || (t.taiLieu as string).length > 6000)) return 'Tài liệu quá dài (tối đa 6.000 ký tự)';
  return '';
}

const respond = (res, status, json, cors) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...cors }); res.end(JSON.stringify(json)); };

async function sendUiFile(res: http.ServerResponse, file: string, headers: http.OutgoingHttpHeaders) {
  try {
    const content = await fs.promises.readFile(file);
    res.writeHead(200, headers);
    res.end(content);
  } catch (e) {
    if (res.destroyed) return;
    if (res.headersSent) { res.destroy(); return; }
    const status = ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '') ? 404 : 500;
    respond(res, status, { loi: status === 404 ? 'Thiếu tệp giao diện.' : 'Không đọc được tệp giao diện.' }, { 'Cache-Control': 'no-store' });
  }
}

export {
  PORT, APP_DIR, FRONTEND_BUILD, OUTPUT_DIR, PRODUCTS_DIR, ALLOWED_ORIGINS, jobs, queue, processes, runNext,
  checkSearchQuery, respond, sendUiFile, capabilities, callAiJson, extractJsonObject, sliceGrid, sliceGrid4x4,
};
