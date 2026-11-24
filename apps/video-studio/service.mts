// Cầu nối chạy trên máy khách: trang Nghiên cứu (revidapi.com hoặc local) gọi vào đây để dựng video bằng bộ dựng trên máy.
// Chạy: npm start  → http://127.0.0.1:8791 . Chỉ nghe 127.0.0.1, khoá API đi theo từng yêu cầu, không ghi ra đĩa.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { api } from './http.mjs';
import { research, findVideos, report, PLATFORMS } from './trend-research.mjs';

const PORT = Number(process.env.CONG || 8791);
const APP_DIR = path.resolve(import.meta.dirname, '..');
const OUTPUT_DIR = path.join(APP_DIR, 'output');
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
const PRODUCTS_DIR = path.join(APP_DIR, 'products');   // thư mục sản phẩm trang web tải lên, mỗi bộ một mã 32 hex
const UPLOAD_EXTENSIONS = /\.(jpe?g|png|webp|mp4|mov|m4v|webm|txt|md|csv|json)$/i;
const ALLOWED_ORIGINS = /^(https:\/\/([a-z0-9-]+\.)?revidapi\.com|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

export const state = { voiceCache: null as null | unknown[], isRunning: false, isScheduleRunning: false };
const jobs = new Map();   // id → { trangThai, nhatKy[], tep, loi }
const queue = [];          // make-video.mjs dùng chung public/ và tam/ nên chạy lần lượt
const processes = new Map(); // id → tiến trình dựng đang chạy, để nút Dừng giết được

function runNext() {
  if (state.isRunning || !queue.length) return;
  state.isRunning = true;
  const { id, thamSo: params, khoa: apiKey } = queue.shift();
  const job = jobs.get(id); job.trangThai = 'dang-chay';
  const file = path.join(OUTPUT_DIR, `${id}.mp4`);
  const args = [path.join(import.meta.dirname, 'make-video.mjs'), '--url', params.url, '--che-do', params.cheDo, '--nen', params.nen === 'tiktok' ? 'tiktok' : 'khac', '--ra', file];
  for (const [k, t] of [['nganh', 'nganh'], ['noi-dau', 'noiDau'], ['thu-muc', 'thuMuc'], ['giong', 'giong'], ['kieu', 'kieu'], ['goc-noi-dung', 'gocNoiDung'], ['canh-doi-song', 'canhDoiSong'], ['xung-ho', 'xungHo'], ['van-phong', 'vanPhong'], ['giong-2', 'giong2'], ['che-sub', 'cheSub'], ['vung-mo', 'vungMo'], ['tep-goc', 'tepGoc'], ['lt', 'lt']]) if (params[t] != null && params[t] !== '') args.push(`--${k}`, String(params[t]));
  if (params.ai) args.push('--ai', '1');
  const chosenModel = params.model; if (chosenModel) args.push('--model-viet', chosenModel);   // bước chỉ có chữ đi model khách chọn; bước xem khung hình cần model đọc ảnh
  const child = spawn(process.execPath, args, { cwd: APP_DIR, env: { ...process.env, REVIDAPI_KEY: apiKey }, detached: true });
  processes.set(id, child);
  const appendLog = (b) => { for (const d of b.toString().split('\n')) if (d.trim() && !/^\s+at /.test(d)) job.nhatKy.push(d.replace(/sk_[A-Za-z0-9]+/g, 'sk_***')); job.nhatKy = job.nhatKy.slice(-60); };
  child.stdout.on('data', appendLog); child.stderr.on('data', appendLog);
  child.on('close', (exitCode) => {
    processes.delete(id);
    if (job.trangThai === 'da-dung') { state.isRunning = false; return runNext(); }
    if (exitCode === 0 && fs.existsSync(file)) { job.trangThai = 'xong'; job.tep = `/files/${id}.mp4`; }
    else { job.trangThai = 'loi'; job.loi = job.nhatKy.filter((d) => /lỗi|Error|tiếng Việt —/i.test(d)).pop() || `Dừng với mã ${exitCode}`; }
    state.isRunning = false; runNext();
  });
}

// Lịch: lưu ở đĩa để chạy cả khi trình duyệt đã tắt. Khoá lấy theo lần lưu lịch gần nhất từ trang (tệp chỉ chủ máy đọc); thiếu thì dùng ~/.revidapi/khoa.
const SCHEDULE_FILE = path.join(APP_DIR, 'lich.json');
const readSchedule = () => { try { return JSON.parse(fs.readFileSync(SCHEDULE_FILE, 'utf8')); } catch { return null; } };
const writeSchedule = (l) => { fs.writeFileSync(SCHEDULE_FILE, JSON.stringify(l, null, 1), { mode: 0o600 }); try { fs.chmodSync(SCHEDULE_FILE, 0o600); } catch {} };
// Khoá lệnh cài ghi ở thư mục bộ dựng (quyền 600).
const machineKey = () => { try { return fs.readFileSync(path.join(APP_DIR, 'khoa'), 'utf8').trim(); } catch { return ''; } };
const scheduleKey = (l) => l?.khoa || machineKey();
const formatDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function isDue(l, d = new Date()) {
  if (!l?.bat || !l.tuKhoa || !Array.isArray(l.gio) || !l.gio.includes(d.getHours())) return null;
  const k = `${formatDate(d)}-${d.getHours()}`;
  return (l.daChay || []).includes(k) ? null : k;
}

async function runSchedule(l, k) {
  if (state.isScheduleRunning) return;
  state.isScheduleRunning = true;
  const apiKey = scheduleKey(l);
  const run: { luc: string; nhatKy: string[]; trangThai: string; viec?: string[] } = { luc: new Date().toISOString(), nhatKy: [], trangThai: 'nghien-cuu' };
  const appendLog = (d) => { run.nhatKy.push(d.replace(/sk_[A-Za-z0-9]+/g, 'sk_***')); };
  const saveRun = () => { const m = readSchedule() || l; m.lanChay = [run, ...(m.lanChay || []).filter((x) => x !== run && x.luc !== run.luc)].slice(0, 20); if (k) m.daChay = [...(m.daChay || []).slice(-60), k]; writeSchedule(m); };
  saveRun();
  try {
    if (!apiKey) throw new Error('Thiếu API key: chạy lại lệnh cài');
    const usedIds = new Set(l.daDung || []);
    for (let i = 0; i < Math.min(3, Math.max(1, Number(l.soVideo) || 1)); i++) {
      const { bai: post, thamSo: params } = await research(l, apiKey, usedIds, appendLog);
      usedIds.add(post.id);
      if (params.thuMuc && !fs.existsSync(params.thuMuc)) delete params.thuMuc;
      const id = randomBytes(16).toString('hex');
      jobs.set(id, { trangThai: 'cho', nhatKy: [], cheDo: params.cheDo, tuLich: true, bai: post.link });
      queue.push({ id, thamSo: params, khoa: apiKey }); runNext();
      (run.viec ||= []).push(id); appendLog(`Đã xếp dựng video ${i + 1}: việc ${id.slice(0, 8)}`);
      const m = readSchedule() || l; m.daDung = [...usedIds].slice(-300); writeSchedule(m);
    }
    run.trangThai = 'da-xep';
  } catch (e) { run.trangThai = 'loi'; appendLog(`Lỗi: ${e instanceof Error ? e.message : e}`); }
  finally { saveRun(); state.isScheduleRunning = false; }
}
setInterval(() => { const l = readSchedule(); const k = isDue(l); if (k) void runSchedule(l, k); }, 60_000);

const CHO_LICH = ['khung', 'doDai', 'bat', 'tuKhoa', 'huong', 'gio', 'nganh', 'moTa', 'giong', 'xungHo', 'vanPhong', 'kieu', 'cheDo', 'soVideo', 'ai', 'thuMuc', 'model', 'khuVuc', 'doiThu', 'thuongHieu', 'taiLieu', 'nen'];
function checkSchedule(t) {
  if (t.nen != null && !(Array.isArray(t.nen) && t.nen.length && t.nen.length <= Object.keys(PLATFORMS).length && t.nen.every((n) => Object.hasOwn(PLATFORMS, n)))) return 'Nền tảng không hợp lệ';
  if (t.huong != null && !['top', 'trend', 'tai-lieu'].includes(t.huong)) return 'Hướng không hợp lệ';
  if (t.khung != null && ![7, 30, 90, 365].includes(t.khung)) return 'Khung ngày không hợp lệ';
  if (t.doDai != null && !['all', 'ngan', 'vua', 'dai'].includes(t.doDai)) return 'Độ dài không hợp lệ';
  if (t.gio != null && !(Array.isArray(t.gio) && t.gio.every((g) => Number.isInteger(g) && g >= 0 && g < 24))) return 'Giờ không hợp lệ';
  if (t.cheDo != null && !['dich', 'viet-lai', 'tao-moi', 'tu-dong'].includes(t.cheDo)) return 'Chế độ không hợp lệ';
  if (t.kieu != null && !['lam-lai','noi-dau','huong-dan','so-sanh','truoc-sau','review','hoi-dap','khuyen-mai','cau-chuyen','meme'].includes(t.kieu)) return 'Kiểu video không hợp lệ';
  for (const k of ['tuKhoa', 'nganh', 'khuVuc', 'doiThu', 'thuongHieu', 'giong', 'xungHo', 'vanPhong', 'thuMuc', 'model']) if (t[k] != null && (typeof t[k] !== 'string' || t[k].startsWith('-') || t[k].length > 500)) return `Giá trị ${k} không hợp lệ`;
  if (t.moTa != null && (typeof t.moTa !== 'string' || t.moTa.length > 3000)) return 'Mô tả quá dài';
  if (t.taiLieu != null && (typeof t.taiLieu !== 'string' || t.taiLieu.length > 6000)) return 'Tài liệu quá dài (tối đa 6.000 ký tự)';
  if (t.thuMuc && !(path.isAbsolute(t.thuMuc) && fs.existsSync(t.thuMuc))) return `Không thấy thư mục ${t.thuMuc}`;
  return '';
}
const publicSchedule = (l) => { if (!l) return null; const { khoa: apiKey, daDung, ...c } = l; const d = new Date(); let toi = null;
  for (let h = 0; h < 48 && l.bat; h++) { const x = new Date(d.getTime() + h * 3.6e6); if (l.gio?.includes(x.getHours()) && !(l.daChay || []).includes(`${formatDate(x)}-${x.getHours()}`)) { toi = `${formatDate(x)} ${x.getHours()}:00`; break; } }
  return { ...c, lanToi: toi, dangChay: state.isScheduleRunning }; };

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


export { PORT, APP_DIR, OUTPUT_DIR, PRODUCTS_DIR, UPLOAD_EXTENSIONS, ALLOWED_ORIGINS, jobs, queue, processes, runNext,
  readSchedule, writeSchedule, machineKey, formatDate, runSchedule, CHO_LICH, checkSchedule, publicSchedule, respond, sendUiFile };
