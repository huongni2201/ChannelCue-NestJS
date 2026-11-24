// Cầu nối chạy trên máy khách: trang Nghiên cứu (revidapi.com hoặc local) gọi vào đây để dựng video bằng bộ dựng trên máy.
// Chạy: npm start  → http://127.0.0.1:8791 . Chỉ nghe 127.0.0.1, khoá API đi theo từng yêu cầu, không ghi ra đĩa.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import { api } from './http.mjs';
import { research, findVideos, report, PLATFORMS } from './trend-research.mjs';

const PORT = Number(process.env.CONG || 8791);
const APP_DIR = path.resolve(import.meta.dirname, '..');
// Thư mục dữ liệu đặt tên tiếng Việt ở bản cũ → tên mới. Máy đã chạy bản cũ giữ nguyên dữ liệu.
for (const [oldName, newName] of [['ket-qua', 'output'], ['san-pham', 'products'], ['xem', 'preview'], ['kho', 'store']]) {
  const from = path.join(APP_DIR, oldName), to = path.join(APP_DIR, newName);
  if (fs.existsSync(from) && !fs.existsSync(to)) fs.renameSync(from, to);
}
const OUTPUT_DIR = path.join(APP_DIR, 'output');
fs.mkdirSync(OUTPUT_DIR, { recursive: true });
const PRODUCTS_DIR = path.join(APP_DIR, 'products');   // thư mục sản phẩm trang web tải lên, mỗi bộ một mã 32 hex
const UPLOAD_EXTENSIONS = /\.(jpe?g|png|webp|mp4|mov|m4v|webm|txt|md|csv|json)$/i;
const ALLOWED_ORIGINS = /^(https:\/\/([a-z0-9-]+\.)?revidapi\.com|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

let voiceCache = null;
const jobs = new Map();   // id → { trangThai, nhatKy[], tep, loi }
const queue = [];          // make-video.mjs dùng chung public/ và tam/ nên chạy lần lượt
let isRunning = false;
const processes = new Map(); // id → tiến trình dựng đang chạy, để nút Dừng giết được
let pageModel = '';       // model khách chọn trên trang, lấy từ lượt gọi AI gần nhất

function runNext() {
  if (isRunning || !queue.length) return;
  isRunning = true;
  const { id, thamSo: params, khoa: apiKey } = queue.shift();
  const job = jobs.get(id); job.trangThai = 'dang-chay';
  const file = path.join(OUTPUT_DIR, `${id}.mp4`);
  const args = [path.join(import.meta.dirname, 'make-video.mjs'), '--url', params.url, '--che-do', params.cheDo, '--nen', params.nen === 'tiktok' ? 'tiktok' : 'khac', '--ra', file];
  for (const [k, t] of [['nganh', 'nganh'], ['noi-dau', 'noiDau'], ['thu-muc', 'thuMuc'], ['giong', 'giong'], ['kieu', 'kieu'], ['goc-noi-dung', 'gocNoiDung'], ['canh-doi-song', 'canhDoiSong'], ['xung-ho', 'xungHo'], ['van-phong', 'vanPhong'], ['giong-2', 'giong2'], ['che-sub', 'cheSub'], ['vung-mo', 'vungMo'], ['tep-goc', 'tepGoc'], ['lt', 'lt']]) if (params[t] != null && params[t] !== '') args.push(`--${k}`, String(params[t]));
  if (params.ai) args.push('--ai', '1');
  const chosenModel = params.model || pageModel; if (chosenModel) args.push('--model-viet', chosenModel);   // bước chỉ có chữ đi model khách chọn; bước xem khung hình cần model đọc ảnh
  const child = spawn(process.execPath, args, { cwd: APP_DIR, env: { ...process.env, REVIDAPI_KEY: apiKey }, detached: true });
  processes.set(id, child);
  const appendLog = (b) => { for (const d of b.toString().split('\n')) if (d.trim() && !/^\s+at /.test(d)) job.nhatKy.push(d.replace(/sk_[A-Za-z0-9]+/g, 'sk_***')); job.nhatKy = job.nhatKy.slice(-60); };
  child.stdout.on('data', appendLog); child.stderr.on('data', appendLog);
  child.on('close', (exitCode) => {
    processes.delete(id);
    if (job.trangThai === 'da-dung') { isRunning = false; return runNext(); }
    if (exitCode === 0 && fs.existsSync(file)) { job.trangThai = 'xong'; job.tep = `/tep/${id}.mp4`; }
    else { job.trangThai = 'loi'; job.loi = job.nhatKy.filter((d) => /lỗi|Error|tiếng Việt —/i.test(d)).pop() || `Dừng với mã ${exitCode}`; }
    isRunning = false; runNext();
  });
}

// Lịch: lưu ở đĩa để chạy cả khi trình duyệt đã tắt. Khoá lấy theo lần lưu lịch gần nhất từ trang (tệp chỉ chủ máy đọc); thiếu thì dùng ~/.revidapi/khoa.
const SCHEDULE_FILE = path.join(APP_DIR, 'lich.json');
const readSchedule = () => { try { return JSON.parse(fs.readFileSync(SCHEDULE_FILE, 'utf8')); } catch { return null; } };
const writeSchedule = (l) => { fs.writeFileSync(SCHEDULE_FILE, JSON.stringify(l, null, 1), { mode: 0o600 }); try { fs.chmodSync(SCHEDULE_FILE, 0o600); } catch {} };
// Khoá lệnh cài ghi ở thư mục bộ dựng (quyền 600); bản cũ còn ở ~/.revidapi/khoa.
const machineKey = () => { for (const f of [path.join(APP_DIR, 'khoa'), path.join(os.homedir(), '.revidapi', 'khoa')]) { try { const k = fs.readFileSync(f, 'utf8').trim(); if (k) return k; } catch {} } return ''; };
const scheduleKey = (l) => l?.khoa || machineKey();
const formatDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let isScheduleRunning = false;

function isDue(l, d = new Date()) {
  if (!l?.bat || !l.tuKhoa || !Array.isArray(l.gio) || !l.gio.includes(d.getHours())) return null;
  const k = `${formatDate(d)}-${d.getHours()}`;
  return (l.daChay || []).includes(k) ? null : k;
}

async function runSchedule(l, k) {
  if (isScheduleRunning) return;
  isScheduleRunning = true;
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
  finally { saveRun(); isScheduleRunning = false; }
}
setInterval(() => { const l = readSchedule(); const k = isDue(l); if (k) void runSchedule(l, k); }, 60_000);

const CHO_LICH = ['khung', 'doDai', 'bat', 'tuKhoa', 'huong', 'gio', 'nganh', 'moTa', 'giong', 'xungHo', 'vanPhong', 'kieu', 'cheDo', 'soVideo', 'ai', 'thuMuc', 'model', 'khuVuc', 'doiThu', 'thuongHieu', 'taiLieu', 'nen'];
function checkSchedule(t) {
  if (t.nen != null && !(Array.isArray(t.nen) && t.nen.length && t.nen.length <= 5 && t.nen.every((n) => Object.hasOwn(PLATFORMS, n)))) return 'Nền tảng không hợp lệ';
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
  return { ...c, lanToi: toi, dangChay: isScheduleRunning }; };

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

export const server = http.createServer(async (req, res) => { try {
  // Chống DNS rebinding: tên miền lạ trỏ về 127.0.0.1 vẫn mang Host lạ.
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return respond(res, 403, { loi: 'Host không được phép' }, {});
  const origin = req.headers.origin || '';
  const cors = ALLOWED_ORIGINS.test(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type,x-api-key', 'Access-Control-Allow-Private-Network': 'true', Vary: 'Origin' } : {};
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (origin && !cors['Access-Control-Allow-Origin']) return respond(res, 403, { loi: 'Nguồn không được phép' }, {});
  const u = new URL(req.url, 'http://x');
  // Trang local do chính cầu nối phục vụ thì dùng khoá đã lưu trên máy; trang khác (kể cả revidapi.com) phải tự gửi khoá.
  const fromOwnPage = origin ? origin === `http://127.0.0.1:${PORT}` || origin === `http://localhost:${PORT}` : req.headers['sec-fetch-site'] === 'same-origin';
  if (!req.headers['x-api-key'] && fromOwnPage) { const k = machineKey(); if (k) req.headers['x-api-key'] = k; }
  if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
    return await sendUiFile(res, path.join(APP_DIR, 'web', 'web.html'), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src https://cdn.jsdelivr.net https://fonts.gstatic.com; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" });
  }
  if (req.method === 'GET' && /^\/(trang\.js|trang\.css|web\.js|web\.css)$/.test(u.pathname)) {
    const dir = u.pathname.endsWith('.js') && u.pathname !== '/web.js'
      ? path.join(import.meta.dirname, 'client') : path.join(APP_DIR, 'web');
    return await sendUiFile(res, path.join(dir, u.pathname.slice(1)), {
      'Content-Type': u.pathname.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
      'Cache-Control': 'no-store',
    });
  }
  // Trang AI Research (bản web chạy local) gọi /v1 qua đây; khoá máy khách chỉ gắn cho trang của chính cầu nối.
  if (u.pathname.startsWith('/v1/') && fromOwnPage) {
    const apiKey = String(req.headers['x-api-key'] || ''); if (!apiKey) return respond(res, 401, { error: { message: 'Thiếu khoá: chạy lại lệnh cài' } }, cors);
    const body = req.method === 'POST' ? Buffer.concat(await (async () => { const a = []; for await (const c of req) a.push(c); return a; })()) : undefined;
    if (body && u.pathname === '/v1/chat/completions') { try { const m = JSON.parse(body.toString()).model; if (m) { pageModel = m; console.log('[v1] model', m); } } catch {} }
    // fetch của Node tự cắt sau 300 giây chờ header → bài nghiên cứu dài báo "Lỗi 500". Dùng https với hạn 20 phút.
    const abort = new AbortController();
    req.on('close', () => { if (!res.writableFinished) abort.abort(); });
    try {
      const r = await api.request({ url: 'https://revidapi.com' + u.pathname + u.search, method: req.method, data: body, headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' }, timeout: 1200000, responseType: 'stream', signal: abort.signal });
      res.writeHead(r.status || 502, { 'Content-Type': String(r.headers['content-type'] || 'application/json'), 'Cache-Control': 'no-store' });
      await new Promise<void>((xong) => { r.data.pipe(res); r.data.on('end', xong); r.data.on('error', () => { res.end(); xong(); }); });
    } catch (e) {
      if (abort.signal.aborted) return;
      if (!res.headersSent) respond(res, 504, { error: { message: 'Máy chủ AI trả lời quá lâu hoặc mất kết nối (' + e.message + '). Thử lại, hoặc chọn model nhanh hơn.' } }, cors); else res.end();
    }
    return;
  }
  if (req.method === 'GET' && u.pathname === '/giong') {
    try { voiceCache ||= await api.get('https://revidapi.com/v1/voice-library', { timeout: 20000 }).then((r) => (r.data.voices || []).map((v) => ({ id: v.id, ten: v.name, gioi: v.gender, vung: v.region }))); return respond(res, 200, voiceCache, cors); }
    catch { voiceCache = null; return respond(res, 502, { loi: 'Không lấy được danh sách giọng' }, cors); }
  }
  // Tải video gốc về máy để khách tua tới chỗ có phụ đề cũ và vẽ khung che (như trang Lồng tiếng).
  if (req.method === 'POST' && u.pathname === '/xem') {
    const apiKey = String(req.headers['x-api-key'] || ''); if (!apiKey) return respond(res, 401, { loi: 'Thiếu khoá: chạy lại lệnh cài' }, cors);
    let body = ''; for await (const c of req) { body += c; if (body.length > 4096) return respond(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
    let link = ''; try { link = String(JSON.parse(body || '{}').url || ''); } catch { /* báo lỗi bên dưới */ }
    if (!/^https?:\/\//.test(link)) return respond(res, 400, { loi: 'Link không hợp lệ' }, cors);
    try {
      const callApi = async (route, t) => { const r = await api.post('https://revidapi.com' + route, t, { headers: { 'x-api-key': apiKey }, timeout: 120000 }); const j = r.data && typeof r.data === 'object' ? r.data : {}; if (r.status >= 400) throw new Error(j?.error?.message || j?.detail || `lỗi ${r.status}`); return j; };
      let v = '';
      if (/douyin\.com|iesdouyin/.test(link)) v = (await callApi('/v1/douyin/download', { url: link })).video_url;
      else if (/tiktok\.com/.test(link)) {
        v = await callApi('/v1/tiktok/download', { url: link }).then((j) => j.video_url).catch(async (e) => {
          const id = /\/video\/(\d+)/.exec(link)?.[1]; if (!id) throw e;
          const d = (await callApi('/v1/tiktok/video', { aweme_id: id }))?.data?.aweme_detail?.video || {};
          return [d.play_addr_h264, d.play_addr, d.download_addr].map((x) => x?.url_list?.[0]).find(Boolean) || Promise.reject(e);
        });
      } else v = (await callApi('/v1/download', { url: link })).video_url;
      const r = await api.get(v, { responseType: 'arraybuffer', ...(/douyinvod|douyincdn/.test(v) ? { headers: { Referer: 'https://www.douyin.com/', 'User-Agent': 'Mozilla/5.0 Chrome/124' } } : {}) });
      if (r.status >= 400) throw new Error(`tải video lỗi ${r.status}`);
      const name = randomBytes(8).toString('hex') + '.mp4', dir = path.join(APP_DIR, 'preview');
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), Buffer.from(r.data));
      return respond(res, 200, { ten: name }, cors);
    } catch (e) { return respond(res, 502, { loi: `Không tải được video: ${String(e.message).slice(0, 160)}` }, cors); }
  }
  if (req.method === 'GET' && /^\/xem\/[0-9a-f]{16}\.mp4$/.test(u.pathname)) {
    const f = path.join(APP_DIR, 'preview', path.basename(u.pathname));
    if (!fs.existsSync(f)) return respond(res, 404, { loi: 'Không còn video' }, cors);
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(f).size, ...cors }); return fs.createReadStream(f).pipe(res);
  }
  if (u.pathname === '/may') return respond(res, 200, { coKhoa: !!(fromOwnPage && machineKey()), thuMuc: OUTPUT_DIR }, cors);
  if (req.method === 'POST' && u.pathname === '/tim') {
    const apiKey = String(req.headers['x-api-key'] || ''); if (!apiKey) return respond(res, 401, { loi: 'Thiếu khoá: chạy lại lệnh cài' }, cors);
    let body = ''; for await (const c of req) { body += c; if (body.length > 32768) return respond(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
    let t; try { t = JSON.parse(body || '{}'); } catch { return respond(res, 400, { loi: 'JSON hỏng' }, cors); }
    if (typeof t.tuKhoa !== 'string' || !t.tuKhoa.trim() || t.tuKhoa.length > 200) return respond(res, 400, { loi: 'Nhập từ khoá' }, cors);
    const q = { tuKhoa: t.tuKhoa.trim(), huong: t.huong, khung: t.khung, doDai: t.doDai, khuVuc: t.khuVuc, doiThu: t.doiThu, thuongHieu: t.thuongHieu, taiLieu: t.taiLieu, nen: t.nen };
    const error = checkSchedule(q); if (error) return respond(res, 400, { loi: error }, cors);
    try {
      const { tong, ds, noi, truyVan: query, loi: loiNen } = await findVideos(q, apiKey);
      // Báo cáo đánh số [n] theo đúng thứ tự ds trả về trang.
      const analysis = t.baoCao && ds.length ? await report(q, apiKey, ds.slice(0, 30)).catch((e) => ({ chu: '', loi: e.message })) : null;
      return respond(res, 200, { tong, ds: ds.slice(0, 30), noi, truyVan: query, loiNen, baoCao: analysis }, cors);
    }
    catch (e) { return respond(res, 502, { loi: e instanceof Error ? e.message.replace(/sk_[A-Za-z0-9]+/g, 'sk_***') : 'Tìm lỗi' }, cors); }
  }
  if (req.method === 'GET' && u.pathname === '/ket-qua') {
    const videoFiles = fs.readdirSync(OUTPUT_DIR).filter((f) => /^[0-9a-f]{32}\.mp4$/.test(f)).map((f) => ({ tep: `/tep/${f}`, luc: fs.statSync(path.join(OUTPUT_DIR, f)).mtimeMs })).sort((a, b) => b.luc - a.luc).slice(0, 30);
    return respond(res, 200, { ds: videoFiles, viec: [...jobs].filter(([, v]) => v.trangThai !== 'xong').map(([id, v]) => ({ id, trangThai: v.trangThai, cuoi: v.nhatKy.at(-1) || '' })) }, cors);
  }
  if (u.pathname === '/suc-khoe') return respond(res, 200, { ok: true, dangChay: isRunning, hang: queue.length }, cors);
  // Tải từng tệp sản phẩm: POST /san-pham/<ma>/<tên tệp>, thân là nội dung tệp. Cần khoá để trang lạ không đổ rác vào máy.
  const productMatch = /^\/san-pham\/([0-9a-f]{32})\/([^/]{1,120})$/.exec(u.pathname);
  if (req.method === 'POST' && productMatch) {
    if (!req.headers['x-api-key']) return respond(res, 401, { loi: 'Thiếu khoá' }, cors);
    const name = decodeURIComponent(productMatch[2]).replace(/[^\p{L}\p{N}._ -]/gu, '_');
    if (name.startsWith('.') || !UPLOAD_EXTENSIONS.test(name)) return respond(res, 400, { loi: `Không nhận loại tệp ${name}` }, cors);
    const dir = path.join(PRODUCTS_DIR, productMatch[1]); fs.mkdirSync(dir, { recursive: true });
    if (fs.readdirSync(dir).length >= 60) return respond(res, 413, { loi: 'Tối đa 60 tệp mỗi sản phẩm' }, cors);
    const tmpFile = path.join(dir, `.${randomBytes(6).toString('hex')}`); const w = fs.createWriteStream(tmpFile); let n = 0;
    for await (const c of req) { n += c.length; if (n > 300 * 1024 * 1024) { w.destroy(); fs.rmSync(tmpFile, { force: true }); return respond(res, 413, { loi: 'Tệp quá 300MB' }, cors); } w.write(c); }
    await new Promise((x) => w.end(x)); fs.renameSync(tmpFile, path.join(dir, name));
    return respond(res, 200, { ok: true, ten: name }, cors);
  }
  if (req.method === 'POST' && u.pathname === '/dung') {
    let body = ''; for await (const c of req) { body += c; if (body.length > 65536) return respond(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
    let t; try { t = JSON.parse(body || '{}'); } catch { return respond(res, 400, { loi: 'JSON hỏng' }, cors); }
    const apiKey = String(req.headers['x-api-key'] || '');
    if (!apiKey || !t.url || !['dich', 'viet-lai', 'tao-moi', 'tu-dong'].includes(t.cheDo)) return respond(res, 400, { loi: 'Thiếu khoá, link hoặc chế độ' }, cors);
    // Link phải là http(s): chuỗi bắt đầu bằng "--" sẽ bị đọc thành tham số của make-video.mjs.
    if (!/^https?:\/\/[^\s]+$/i.test(String(t.url))) return respond(res, 400, { loi: 'Link không hợp lệ' }, cors);
    if (t.kieu != null && !['lam-lai','noi-dau','huong-dan','so-sanh','truoc-sau','review','hoi-dap','khuyen-mai','cau-chuyen','meme'].includes(t.kieu)) return respond(res, 400, { loi: 'Kiểu video không hợp lệ' }, cors);
    if (t.canhDoiSong != null && !['pexels','anh-ai','video-ai'].includes(t.canhDoiSong)) return respond(res, 400, { loi: 'Nguồn cảnh không hợp lệ' }, cors);
    if (t.gocNoiDung != null && (typeof t.gocNoiDung !== 'string' || t.gocNoiDung.startsWith('-') || t.gocNoiDung.length > 2000)) return respond(res, 400, { loi: 'Góc nội dung không hợp lệ' }, cors);
    if (t.vungMo != null) { try { const k = JSON.parse(String(t.vungMo)); if (!Array.isArray(k) || k.length > 8 || !k.every((o) => ['x', 'y', 'w', 'h'].every((c) => typeof o[c] === 'number' && o[c] >= 0 && o[c] <= 1))) throw 0; } catch { return respond(res, 400, { loi: 'Khung che không hợp lệ' }, cors); } }
    if (t.tepGoc != null) { if (!/^[0-9a-f]{16}\.mp4$/.test(String(t.tepGoc))) return respond(res, 400, { loi: 'Tệp gốc không hợp lệ' }, cors); t.tepGoc = path.join(APP_DIR, 'preview', String(t.tepGoc)); }
    if (t.lt != null) { try { const o = JSON.parse(String(t.lt)); const SO = { tocDo: [0.7, 1.5], amLuongGiongGoc: [0, 1], amLuongNhac: [0, 1], viTriPhuDe: [5, 95], coChu: [10, 60], phong: [1, 2], tocDoVideo: [0.8, 1.3] }; const g: Record<string, string | number | boolean> = {}; for (const [k, [a, b]] of Object.entries(SO)) if (o[k] != null) { const v = Number(o[k]); if (!(v >= a && v <= b)) throw 0; g[k] = v; } for (const k of ['chenPhuDe', 'latNgang', 'xoaMetadata']) if (o[k] != null) g[k] = !!o[k]; if (o.kieuPhuDe) { if (!/^[a-z_]{1,30}$/.test(o.kieuPhuDe)) throw 0; g.kieuPhuDe = o.kieuPhuDe; } if (o.ngonNgu) { if (!/^[a-z]{2}$/.test(o.ngonNgu)) throw 0; g.ngonNgu = o.ngonNgu; } t.lt = JSON.stringify(g); } catch { return respond(res, 400, { loi: 'Tuỳ chỉnh lồng tiếng không hợp lệ' }, cors); } }
    if (t.cheSub != null && !['0', '1'].includes(String(t.cheSub))) return respond(res, 400, { loi: 'Che sub không hợp lệ' }, cors);
    for (const k of ['giong', 'giong2']) if (t[k] != null && t[k] !== '' && !/^\d{1,6}$/.test(String(t[k]))) return respond(res, 400, { loi: 'Giọng không hợp lệ' }, cors);
    for (const k of ['nganh', 'noiDau', 'giong', 'thuMuc', 'xungHo', 'vanPhong']) if (t[k] != null && (typeof t[k] !== 'string' || t[k].startsWith('-') || t[k].length > 500)) return respond(res, 400, { loi: `Giá trị ${k} không hợp lệ` }, cors);
    if (t.sanPham != null) { if (!/^[0-9a-f]{32}$/.test(String(t.sanPham)) || !fs.existsSync(path.join(PRODUCTS_DIR, t.sanPham))) return respond(res, 400, { loi: 'Chưa tải thư mục sản phẩm' }, cors); t.thuMuc = path.join(PRODUCTS_DIR, t.sanPham); }
    if (t.thuMuc && !(path.isAbsolute(t.thuMuc) && fs.existsSync(t.thuMuc) && fs.statSync(t.thuMuc).isDirectory())) return respond(res, 400, { loi: `Không thấy thư mục ${t.thuMuc}` }, cors);
    const id = randomBytes(16).toString('hex');   // tệp tải được bằng <video> từ trang bất kỳ, nên tên phải không đoán được
    jobs.set(id, { trangThai: 'cho', nhatKy: [], cheDo: t.cheDo });
    queue.push({ id, thamSo: t, khoa: apiKey }); runNext();
    return respond(res, 200, { id, truoc: queue.length - 1 }, cors);
  }
  if (u.pathname === '/lich' || u.pathname === '/lich/chay-ngay') {
    if (!req.headers['x-api-key']) return respond(res, 401, { loi: 'Thiếu khoá' }, cors);
    if (req.method === 'GET') return respond(res, 200, publicSchedule(readSchedule()) || {}, cors);
    if (req.method !== 'POST') return respond(res, 405, { loi: 'Sai phương thức' }, cors);
    let body = ''; for await (const c of req) { body += c; if (body.length > 65536) return respond(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
    let t; try { t = JSON.parse(body || '{}'); } catch { return respond(res, 400, { loi: 'JSON hỏng' }, cors); }
    const error = checkSchedule(t); if (error) return respond(res, 400, { loi: error }, cors);
    const l = { ...(readSchedule() || { daChay: [] }) };
    for (const k of CHO_LICH) if (t[k] !== undefined) l[k] = t[k];
    l.khoa = String(req.headers['x-api-key']);
    writeSchedule(l);
    if (u.pathname === '/lich/chay-ngay') { if (!l.tuKhoa) return respond(res, 400, { loi: 'Thiếu từ khoá' }, cors); if (isScheduleRunning) return respond(res, 409, { loi: 'Lịch đang chạy' }, cors); void runSchedule(l, null); }
    return respond(res, 200, publicSchedule(readSchedule()), cors);
  }
  // Kho báo cáo của trang AI Research: mỗi bản ghi một tệp JSON trong kho/<bo|lich>/.
  const storeMatch = fromOwnPage && /^\/kho\/(bo|lich)(?:\/([\w-]{1,80}))?$/.exec(u.pathname);
  if (storeMatch) {
    const storeDir = path.join(APP_DIR, 'store', storeMatch[1]); fs.mkdirSync(storeDir, { recursive: true });
    if (req.method === 'GET' && !storeMatch[2]) return respond(res, 200, fs.readdirSync(storeDir).filter((f) => f.endsWith('.json')).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(storeDir, f), 'utf8')); } catch { return null; } }).filter(Boolean), cors);
    if (req.method === 'PUT' && !storeMatch[2]) {
      const a = []; for await (const c of req) a.push(c);
      let v; try { v = JSON.parse(Buffer.concat(a).toString()); } catch { return respond(res, 400, { loi: 'Dữ liệu hỏng' }, cors); }
      if (!/^[\w-]{1,80}$/.test(String(v?.id || ''))) return respond(res, 400, { loi: 'Thiếu id' }, cors);
      fs.writeFileSync(path.join(storeDir, `${v.id}.json`), JSON.stringify(v)); return respond(res, 200, { ok: true }, cors);
    }
    if (req.method === 'DELETE' && storeMatch[2]) { fs.rmSync(path.join(storeDir, `${storeMatch[2]}.json`), { force: true }); return respond(res, 200, { ok: true }, cors); }
  }
  const stopMatch = req.method === 'POST' && /^\/viec\/([0-9a-f]{32})\/dung$/.exec(u.pathname);
  if (stopMatch) {
    const v = jobs.get(stopMatch[1]); if (!v) return respond(res, 404, { loi: 'Không có việc này' }, cors);
    const i = queue.findIndex((h) => h.id === stopMatch[1]); if (i >= 0) queue.splice(i, 1);
    if (v.trangThai === 'cho' || v.trangThai === 'dang-chay') { v.trangThai = 'da-dung'; v.loi = 'Đã dừng'; const tt = processes.get(stopMatch[1]); if (tt) try { process.kill(-tt.pid, 'SIGTERM'); } catch { tt.kill('SIGTERM'); } }
    return respond(res, 200, v, cors);
  }
  const m = /^\/viec\/([0-9a-f]{32})$/.exec(u.pathname);
  if (m) return jobs.has(m[1]) ? respond(res, 200, jobs.get(m[1]), cors) : respond(res, 404, { loi: 'Không có việc này' }, cors);
  const f = /^\/tep\/([0-9a-f]{32}\.mp4)$/.exec(u.pathname);
  if (f && fs.existsSync(path.join(OUTPUT_DIR, f[1]))) {
    const p = path.join(OUTPUT_DIR, f[1]); const n = fs.statSync(p).size;
    const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (r) { const a = +r[1], b = Math.min(r[2] ? +r[2] : n - 1, n - 1); if (a > b) { res.writeHead(416, { ...cors, 'Content-Range': `bytes */${n}` }); return res.end(); } res.writeHead(206, { ...cors, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': b - a + 1 }); return fs.createReadStream(p, { start: a, end: b }).pipe(res); }
    res.writeHead(200, { ...cors, 'Content-Type': 'video/mp4', 'Content-Length': n, 'Accept-Ranges': 'bytes' }); return fs.createReadStream(p).pipe(res);
  }
  respond(res, 404, { loi: 'Không có' }, cors);
  } catch (e) { if (!res.headersSent) respond(res, 500, { loi: 'Lỗi cầu nối' }, {}); }
});
if (!process.env.REVID_GOP) server.listen(PORT, '127.0.0.1', () => console.log(`ChannelCue · Dựng video: http://127.0.0.1:${PORT}`));
