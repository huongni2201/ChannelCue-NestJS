// Cầu nối chạy trên máy khách: trang Nghiên cứu (revidapi.com hoặc local) gọi vào đây để dựng video bằng bộ dựng trên máy.
// Chạy: npm start  → http://127.0.0.1:8791 . Chỉ nghe 127.0.0.1, khoá API đi theo từng yêu cầu, không ghi ra đĩa.
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import { nghienCuu, timVideo, baoCao, NEN } from './tu-dong.mjs';

const CONG = Number(process.env.CONG || 8791);
const THU = path.resolve(import.meta.dirname, '..');
const RA = path.join(THU, 'ket-qua');
fs.mkdirSync(RA, { recursive: true });
const SP = path.join(THU, 'san-pham');   // thư mục sản phẩm trang web tải lên, mỗi bộ một mã 32 hex
const DUOI = /\.(jpe?g|png|webp|mp4|mov|m4v|webm|txt|md|csv|json)$/i;
const NGUON_DUOC = /^(https:\/\/([a-z0-9-]+\.)?revidapi\.com|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)$/;

let gionCache = null;
const viec = new Map();   // id → { trangThai, nhatKy[], tep, loi }
const hang = [];          // dung.mjs dùng chung public/ và tam/ nên chạy lần lượt
let dangChay = false;
const tienTrinh = new Map(); // id → tiến trình dựng đang chạy, để nút Dừng giết được
let modelTrang = '';       // model khách chọn trên trang, lấy từ lượt gọi AI gần nhất

function chayTiep() {
  if (dangChay || !hang.length) return;
  dangChay = true;
  const { id, thamSo, khoa } = hang.shift();
  const v = viec.get(id); v.trangThai = 'dang-chay';
  const tep = path.join(RA, `${id}.mp4`);
  const a = [path.join(import.meta.dirname, 'dung.mjs'), '--url', thamSo.url, '--che-do', thamSo.cheDo, '--nen', thamSo.nen === 'tiktok' ? 'tiktok' : 'khac', '--ra', tep];
  for (const [k, t] of [['nganh', 'nganh'], ['noi-dau', 'noiDau'], ['thu-muc', 'thuMuc'], ['giong', 'giong'], ['kieu', 'kieu'], ['goc-noi-dung', 'gocNoiDung'], ['canh-doi-song', 'canhDoiSong'], ['xung-ho', 'xungHo'], ['van-phong', 'vanPhong'], ['giong-2', 'giong2'], ['che-sub', 'cheSub'], ['vung-mo', 'vungMo'], ['tep-goc', 'tepGoc'], ['lt', 'lt']]) if (thamSo[t] != null && thamSo[t] !== '') a.push(`--${k}`, String(thamSo[t]));
  if (thamSo.ai) a.push('--ai', '1');
  const mo = thamSo.model || modelTrang; if (mo) a.push('--model-viet', mo);   // bước chỉ có chữ đi model khách chọn; bước xem khung hình cần model đọc ảnh
  const p = spawn(process.execPath, a, { cwd: THU, env: { ...process.env, REVIDAPI_KEY: khoa }, detached: true });
  tienTrinh.set(id, p);
  const ghi = (b) => { for (const d of b.toString().split('\n')) if (d.trim() && !/^\s+at /.test(d)) v.nhatKy.push(d.replace(/sk_[A-Za-z0-9]+/g, 'sk_***')); v.nhatKy = v.nhatKy.slice(-60); };
  p.stdout.on('data', ghi); p.stderr.on('data', ghi);
  p.on('close', (ma) => {
    tienTrinh.delete(id);
    if (v.trangThai === 'da-dung') { dangChay = false; return chayTiep(); }
    if (ma === 0 && fs.existsSync(tep)) { v.trangThai = 'xong'; v.tep = `/tep/${id}.mp4`; }
    else { v.trangThai = 'loi'; v.loi = v.nhatKy.filter((d) => /lỗi|Error|tiếng Việt —/i.test(d)).pop() || `Dừng với mã ${ma}`; }
    dangChay = false; chayTiep();
  });
}

// Lịch: lưu ở đĩa để chạy cả khi trình duyệt đã tắt. Khoá lấy theo lần lưu lịch gần nhất từ trang (tệp chỉ chủ máy đọc); thiếu thì dùng ~/.revidapi/khoa.
const TEP_LICH = path.join(THU, 'lich.json');
const docLich = () => { try { return JSON.parse(fs.readFileSync(TEP_LICH, 'utf8')); } catch { return null; } };
const ghiLich = (l) => { fs.writeFileSync(TEP_LICH, JSON.stringify(l, null, 1), { mode: 0o600 }); try { fs.chmodSync(TEP_LICH, 0o600); } catch {} };
// Khoá lệnh cài ghi ở thư mục bộ dựng (quyền 600); bản cũ còn ở ~/.revidapi/khoa.
const khoaMay = () => { for (const f of [path.join(THU, 'khoa'), path.join(os.homedir(), '.revidapi', 'khoa')]) { try { const k = fs.readFileSync(f, 'utf8').trim(); if (k) return k; } catch {} } return ''; };
const khoaLich = (l) => l?.khoa || khoaMay();
const ngayGio = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let lichDangChay = false;

function denHan(l, d = new Date()) {
  if (!l?.bat || !l.tuKhoa || !Array.isArray(l.gio) || !l.gio.includes(d.getHours())) return null;
  const k = `${ngayGio(d)}-${d.getHours()}`;
  return (l.daChay || []).includes(k) ? null : k;
}

async function chayLich(l, k) {
  if (lichDangChay) return;
  lichDangChay = true;
  const khoa = khoaLich(l);
  const lan: { luc: string; nhatKy: string[]; trangThai: string; viec?: string[] } = { luc: new Date().toISOString(), nhatKy: [], trangThai: 'nghien-cuu' };
  const ghi = (d) => { lan.nhatKy.push(d.replace(/sk_[A-Za-z0-9]+/g, 'sk_***')); };
  const luu = () => { const m = docLich() || l; m.lanChay = [lan, ...(m.lanChay || []).filter((x) => x !== lan && x.luc !== lan.luc)].slice(0, 20); if (k) m.daChay = [...(m.daChay || []).slice(-60), k]; ghiLich(m); };
  luu();
  try {
    if (!khoa) throw new Error('Thiếu API key: chạy lại lệnh cài');
    const daDung = new Set(l.daDung || []);
    for (let i = 0; i < Math.min(3, Math.max(1, Number(l.soVideo) || 1)); i++) {
      const { bai, thamSo } = await nghienCuu(l, khoa, daDung, ghi);
      daDung.add(bai.id);
      if (thamSo.thuMuc && !fs.existsSync(thamSo.thuMuc)) delete thamSo.thuMuc;
      const id = randomBytes(16).toString('hex');
      viec.set(id, { trangThai: 'cho', nhatKy: [], cheDo: thamSo.cheDo, tuLich: true, bai: bai.link });
      hang.push({ id, thamSo, khoa }); chayTiep();
      (lan.viec ||= []).push(id); ghi(`Đã xếp dựng video ${i + 1}: việc ${id.slice(0, 8)}`);
      const m = docLich() || l; m.daDung = [...daDung].slice(-300); ghiLich(m);
    }
    lan.trangThai = 'da-xep';
  } catch (e) { lan.trangThai = 'loi'; ghi(`Lỗi: ${e instanceof Error ? e.message : e}`); }
  finally { luu(); lichDangChay = false; }
}
setInterval(() => { const l = docLich(); const k = denHan(l); if (k) void chayLich(l, k); }, 60_000);

const CHO_LICH = ['khung', 'doDai', 'bat', 'tuKhoa', 'huong', 'gio', 'nganh', 'moTa', 'giong', 'xungHo', 'vanPhong', 'kieu', 'cheDo', 'soVideo', 'ai', 'thuMuc', 'model', 'khuVuc', 'doiThu', 'thuongHieu', 'taiLieu', 'nen'];
function kiemLich(t) {
  if (t.nen != null && !(Array.isArray(t.nen) && t.nen.length && t.nen.length <= 5 && t.nen.every((n) => Object.hasOwn(NEN, n)))) return 'Nền tảng không hợp lệ';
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
const lichCongKhai = (l) => { if (!l) return null; const { khoa, daDung, ...c } = l; const d = new Date(); let toi = null;
  for (let h = 0; h < 48 && l.bat; h++) { const x = new Date(d.getTime() + h * 3.6e6); if (l.gio?.includes(x.getHours()) && !(l.daChay || []).includes(`${ngayGio(x)}-${x.getHours()}`)) { toi = `${ngayGio(x)} ${x.getHours()}:00`; break; } }
  return { ...c, lanToi: toi, dangChay: lichDangChay }; };

const tl = (res, ma, j, cors) => { res.writeHead(ma, { 'Content-Type': 'application/json; charset=utf-8', ...cors }); res.end(JSON.stringify(j)); };

async function guiTepGiaoDien(res: http.ServerResponse, tep: string, headers: http.OutgoingHttpHeaders) {
  try {
    const noiDung = await fs.promises.readFile(tep);
    res.writeHead(200, headers);
    res.end(noiDung);
  } catch (e) {
    if (res.destroyed) return;
    if (res.headersSent) { res.destroy(); return; }
    const ma = ['ENOENT', 'ENOTDIR'].includes((e as NodeJS.ErrnoException).code ?? '') ? 404 : 500;
    tl(res, ma, { loi: ma === 404 ? 'Thiếu tệp giao diện.' : 'Không đọc được tệp giao diện.' }, { 'Cache-Control': 'no-store' });
  }
}

export const server = http.createServer(async (req, res) => { try {
  // Chống DNS rebinding: tên miền lạ trỏ về 127.0.0.1 vẫn mang Host lạ.
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(req.headers.host || '')) return tl(res, 403, { loi: 'Host không được phép' }, {});
  const goc = req.headers.origin || '';
  const cors = NGUON_DUOC.test(goc) ? { 'Access-Control-Allow-Origin': goc, 'Access-Control-Allow-Headers': 'content-type,x-api-key', 'Access-Control-Allow-Private-Network': 'true', Vary: 'Origin' } : {};
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  if (goc && !cors['Access-Control-Allow-Origin']) return tl(res, 403, { loi: 'Nguồn không được phép' }, {});
  const u = new URL(req.url, 'http://x');
  // Trang local do chính cầu nối phục vụ thì dùng khoá đã lưu trên máy; trang khác (kể cả revidapi.com) phải tự gửi khoá.
  const tuTrang = goc ? goc === `http://127.0.0.1:${CONG}` || goc === `http://localhost:${CONG}` : req.headers['sec-fetch-site'] === 'same-origin';
  if (!req.headers['x-api-key'] && tuTrang) { const k = khoaMay(); if (k) req.headers['x-api-key'] = k; }
  if (req.method === 'GET' && (u.pathname === '/' || u.pathname === '/index.html')) {
    return await guiTepGiaoDien(res, path.join(THU, 'trang', 'web.html'), { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src https://cdn.jsdelivr.net https://fonts.gstatic.com; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" });
  }
  if (req.method === 'GET' && /^\/(trang\.js|trang\.css|web\.js|web\.css)$/.test(u.pathname)) {
    const dir = u.pathname.endsWith('.js') && u.pathname !== '/web.js'
      ? path.join(import.meta.dirname, 'client') : path.join(THU, 'trang');
    return await guiTepGiaoDien(res, path.join(dir, u.pathname.slice(1)), {
      'Content-Type': u.pathname.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
      'Cache-Control': 'no-store',
    });
  }
  // Trang AI Research (bản web chạy local) gọi /v1 qua đây; khoá máy khách chỉ gắn cho trang của chính cầu nối.
  if (u.pathname.startsWith('/v1/') && tuTrang) {
    const khoa = String(req.headers['x-api-key'] || ''); if (!khoa) return tl(res, 401, { error: { message: 'Thiếu khoá: chạy lại lệnh cài' } }, cors);
    const than = req.method === 'POST' ? Buffer.concat(await (async () => { const a = []; for await (const c of req) a.push(c); return a; })()) : undefined;
    if (than && u.pathname === '/v1/chat/completions') { try { const m = JSON.parse(than.toString()).model; if (m) { modelTrang = m; console.log('[v1] model', m); } } catch {} }
    // fetch của Node tự cắt sau 300 giây chờ header → bài nghiên cứu dài báo "Lỗi 500". Dùng https với hạn 20 phút.
    return await new Promise((xong) => {
      const ra = https.request('https://revidapi.com' + u.pathname + u.search, { method: req.method, headers: { 'x-api-key': khoa, 'Content-Type': 'application/json', ...(than ? { 'Content-Length': than.length } : {}) }, timeout: 1200000 }, (r) => {
        res.writeHead(r.statusCode || 502, { 'Content-Type': r.headers['content-type'] || 'application/json', 'Cache-Control': 'no-store' });
        r.pipe(res); r.on('end', xong); r.on('error', () => { res.end(); xong(); });
      });
      ra.on('timeout', () => ra.destroy(new Error('quá 20 phút')));
      ra.on('error', (e) => { if (!res.headersSent) tl(res, 504, { error: { message: 'Máy chủ AI trả lời quá lâu hoặc mất kết nối (' + e.message + '). Thử lại, hoặc chọn model nhanh hơn.' } }, cors); else res.end(); xong(); });
      req.on('close', () => { if (!res.writableFinished) ra.destroy(); });
      ra.end(than);
    });
  }
  if (req.method === 'GET' && u.pathname === '/giong') {
    try { gionCache ||= await fetch('https://revidapi.com/v1/voice-library', { signal: AbortSignal.timeout(20000) }).then((r) => r.json()).then((j) => (j.voices || []).map((v) => ({ id: v.id, ten: v.name, gioi: v.gender, vung: v.region }))); return tl(res, 200, gionCache, cors); }
    catch { gionCache = null; return tl(res, 502, { loi: 'Không lấy được danh sách giọng' }, cors); }
  }
  // Tải video gốc về máy để khách tua tới chỗ có phụ đề cũ và vẽ khung che (như trang Lồng tiếng).
  if (req.method === 'POST' && u.pathname === '/xem') {
    const khoa = String(req.headers['x-api-key'] || ''); if (!khoa) return tl(res, 401, { loi: 'Thiếu khoá: chạy lại lệnh cài' }, cors);
    let than = ''; for await (const c of req) { than += c; if (than.length > 4096) return tl(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
    let link = ''; try { link = String(JSON.parse(than || '{}').url || ''); } catch { /* báo lỗi bên dưới */ }
    if (!/^https?:\/\//.test(link)) return tl(res, 400, { loi: 'Link không hợp lệ' }, cors);
    try {
      const goi = async (duong, t) => { const r = await fetch('https://revidapi.com' + duong, { method: 'POST', headers: { 'x-api-key': khoa, 'Content-Type': 'application/json' }, body: JSON.stringify(t), signal: AbortSignal.timeout(120000) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j?.error?.message || j?.detail || `lỗi ${r.status}`); return j; };
      let v = '';
      if (/douyin\.com|iesdouyin/.test(link)) v = (await goi('/v1/douyin/download', { url: link })).video_url;
      else if (/tiktok\.com/.test(link)) {
        v = await goi('/v1/tiktok/download', { url: link }).then((j) => j.video_url).catch(async (e) => {
          const id = /\/video\/(\d+)/.exec(link)?.[1]; if (!id) throw e;
          const d = (await goi('/v1/tiktok/video', { aweme_id: id }))?.data?.aweme_detail?.video || {};
          return [d.play_addr_h264, d.play_addr, d.download_addr].map((x) => x?.url_list?.[0]).find(Boolean) || Promise.reject(e);
        });
      } else v = (await goi('/v1/download', { url: link })).video_url;
      const r = await fetch(v, /douyinvod|douyincdn/.test(v) ? { headers: { Referer: 'https://www.douyin.com/', 'User-Agent': 'Mozilla/5.0 Chrome/124' } } : undefined);
      if (!r.ok) throw new Error(`tải video lỗi ${r.status}`);
      const ten = randomBytes(8).toString('hex') + '.mp4', dir = path.join(THU, 'xem');
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, ten), Buffer.from(await r.arrayBuffer()));
      return tl(res, 200, { ten }, cors);
    } catch (e) { return tl(res, 502, { loi: `Không tải được video: ${String(e.message).slice(0, 160)}` }, cors); }
  }
  if (req.method === 'GET' && /^\/xem\/[0-9a-f]{16}\.mp4$/.test(u.pathname)) {
    const f = path.join(THU, 'xem', path.basename(u.pathname));
    if (!fs.existsSync(f)) return tl(res, 404, { loi: 'Không còn video' }, cors);
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(f).size, ...cors }); return fs.createReadStream(f).pipe(res);
  }
  if (u.pathname === '/may') return tl(res, 200, { coKhoa: !!(tuTrang && khoaMay()), thuMuc: RA }, cors);
  if (req.method === 'POST' && u.pathname === '/tim') {
    const khoa = String(req.headers['x-api-key'] || ''); if (!khoa) return tl(res, 401, { loi: 'Thiếu khoá: chạy lại lệnh cài' }, cors);
    let than = ''; for await (const c of req) { than += c; if (than.length > 32768) return tl(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
    let t; try { t = JSON.parse(than || '{}'); } catch { return tl(res, 400, { loi: 'JSON hỏng' }, cors); }
    if (typeof t.tuKhoa !== 'string' || !t.tuKhoa.trim() || t.tuKhoa.length > 200) return tl(res, 400, { loi: 'Nhập từ khoá' }, cors);
    const q = { tuKhoa: t.tuKhoa.trim(), huong: t.huong, khung: t.khung, doDai: t.doDai, khuVuc: t.khuVuc, doiThu: t.doiThu, thuongHieu: t.thuongHieu, taiLieu: t.taiLieu, nen: t.nen };
    const loi = kiemLich(q); if (loi) return tl(res, 400, { loi }, cors);
    try {
      const { tong, ds, noi, truyVan, loi: loiNen } = await timVideo(q, khoa);
      // Báo cáo đánh số [n] theo đúng thứ tự ds trả về trang.
      const bc = t.baoCao && ds.length ? await baoCao(q, khoa, ds.slice(0, 30)).catch((e) => ({ chu: '', loi: e.message })) : null;
      return tl(res, 200, { tong, ds: ds.slice(0, 30), noi, truyVan, loiNen, baoCao: bc }, cors);
    }
    catch (e) { return tl(res, 502, { loi: e instanceof Error ? e.message.replace(/sk_[A-Za-z0-9]+/g, 'sk_***') : 'Tìm lỗi' }, cors); }
  }
  if (req.method === 'GET' && u.pathname === '/ket-qua') {
    const ds = fs.readdirSync(RA).filter((f) => /^[0-9a-f]{32}\.mp4$/.test(f)).map((f) => ({ tep: `/tep/${f}`, luc: fs.statSync(path.join(RA, f)).mtimeMs })).sort((a, b) => b.luc - a.luc).slice(0, 30);
    return tl(res, 200, { ds, viec: [...viec].filter(([, v]) => v.trangThai !== 'xong').map(([id, v]) => ({ id, trangThai: v.trangThai, cuoi: v.nhatKy.at(-1) || '' })) }, cors);
  }
  if (u.pathname === '/suc-khoe') return tl(res, 200, { ok: true, dangChay, hang: hang.length }, cors);
  // Tải từng tệp sản phẩm: POST /san-pham/<ma>/<tên tệp>, thân là nội dung tệp. Cần khoá để trang lạ không đổ rác vào máy.
  const sp = /^\/san-pham\/([0-9a-f]{32})\/([^/]{1,120})$/.exec(u.pathname);
  if (req.method === 'POST' && sp) {
    if (!req.headers['x-api-key']) return tl(res, 401, { loi: 'Thiếu khoá' }, cors);
    const ten = decodeURIComponent(sp[2]).replace(/[^\p{L}\p{N}._ -]/gu, '_');
    if (ten.startsWith('.') || !DUOI.test(ten)) return tl(res, 400, { loi: `Không nhận loại tệp ${ten}` }, cors);
    const dir = path.join(SP, sp[1]); fs.mkdirSync(dir, { recursive: true });
    if (fs.readdirSync(dir).length >= 60) return tl(res, 413, { loi: 'Tối đa 60 tệp mỗi sản phẩm' }, cors);
    const tam = path.join(dir, `.${randomBytes(6).toString('hex')}`); const w = fs.createWriteStream(tam); let n = 0;
    for await (const c of req) { n += c.length; if (n > 300 * 1024 * 1024) { w.destroy(); fs.rmSync(tam, { force: true }); return tl(res, 413, { loi: 'Tệp quá 300MB' }, cors); } w.write(c); }
    await new Promise((x) => w.end(x)); fs.renameSync(tam, path.join(dir, ten));
    return tl(res, 200, { ok: true, ten }, cors);
  }
  if (req.method === 'POST' && u.pathname === '/dung') {
    let than = ''; for await (const c of req) { than += c; if (than.length > 65536) return tl(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
    let t; try { t = JSON.parse(than || '{}'); } catch { return tl(res, 400, { loi: 'JSON hỏng' }, cors); }
    const khoa = String(req.headers['x-api-key'] || '');
    if (!khoa || !t.url || !['dich', 'viet-lai', 'tao-moi', 'tu-dong'].includes(t.cheDo)) return tl(res, 400, { loi: 'Thiếu khoá, link hoặc chế độ' }, cors);
    // Link phải là http(s): chuỗi bắt đầu bằng "--" sẽ bị đọc thành tham số của dung.mjs.
    if (!/^https?:\/\/[^\s]+$/i.test(String(t.url))) return tl(res, 400, { loi: 'Link không hợp lệ' }, cors);
    if (t.kieu != null && !['lam-lai','noi-dau','huong-dan','so-sanh','truoc-sau','review','hoi-dap','khuyen-mai','cau-chuyen','meme'].includes(t.kieu)) return tl(res, 400, { loi: 'Kiểu video không hợp lệ' }, cors);
    if (t.canhDoiSong != null && !['pexels','anh-ai','video-ai'].includes(t.canhDoiSong)) return tl(res, 400, { loi: 'Nguồn cảnh không hợp lệ' }, cors);
    if (t.gocNoiDung != null && (typeof t.gocNoiDung !== 'string' || t.gocNoiDung.startsWith('-') || t.gocNoiDung.length > 2000)) return tl(res, 400, { loi: 'Góc nội dung không hợp lệ' }, cors);
    if (t.vungMo != null) { try { const k = JSON.parse(String(t.vungMo)); if (!Array.isArray(k) || k.length > 8 || !k.every((o) => ['x', 'y', 'w', 'h'].every((c) => typeof o[c] === 'number' && o[c] >= 0 && o[c] <= 1))) throw 0; } catch { return tl(res, 400, { loi: 'Khung che không hợp lệ' }, cors); } }
    if (t.tepGoc != null) { if (!/^[0-9a-f]{16}\.mp4$/.test(String(t.tepGoc))) return tl(res, 400, { loi: 'Tệp gốc không hợp lệ' }, cors); t.tepGoc = path.join(THU, 'xem', String(t.tepGoc)); }
    if (t.lt != null) { try { const o = JSON.parse(String(t.lt)); const SO = { tocDo: [0.7, 1.5], amLuongGiongGoc: [0, 1], amLuongNhac: [0, 1], viTriPhuDe: [5, 95], coChu: [10, 60], phong: [1, 2], tocDoVideo: [0.8, 1.3] }; const g: Record<string, string | number | boolean> = {}; for (const [k, [a, b]] of Object.entries(SO)) if (o[k] != null) { const v = Number(o[k]); if (!(v >= a && v <= b)) throw 0; g[k] = v; } for (const k of ['chenPhuDe', 'latNgang', 'xoaMetadata']) if (o[k] != null) g[k] = !!o[k]; if (o.kieuPhuDe) { if (!/^[a-z_]{1,30}$/.test(o.kieuPhuDe)) throw 0; g.kieuPhuDe = o.kieuPhuDe; } if (o.ngonNgu) { if (!/^[a-z]{2}$/.test(o.ngonNgu)) throw 0; g.ngonNgu = o.ngonNgu; } t.lt = JSON.stringify(g); } catch { return tl(res, 400, { loi: 'Tuỳ chỉnh lồng tiếng không hợp lệ' }, cors); } }
    if (t.cheSub != null && !['0', '1'].includes(String(t.cheSub))) return tl(res, 400, { loi: 'Che sub không hợp lệ' }, cors);
    for (const k of ['giong', 'giong2']) if (t[k] != null && t[k] !== '' && !/^\d{1,6}$/.test(String(t[k]))) return tl(res, 400, { loi: 'Giọng không hợp lệ' }, cors);
    for (const k of ['nganh', 'noiDau', 'giong', 'thuMuc', 'xungHo', 'vanPhong']) if (t[k] != null && (typeof t[k] !== 'string' || t[k].startsWith('-') || t[k].length > 500)) return tl(res, 400, { loi: `Giá trị ${k} không hợp lệ` }, cors);
    if (t.sanPham != null) { if (!/^[0-9a-f]{32}$/.test(String(t.sanPham)) || !fs.existsSync(path.join(SP, t.sanPham))) return tl(res, 400, { loi: 'Chưa tải thư mục sản phẩm' }, cors); t.thuMuc = path.join(SP, t.sanPham); }
    if (t.thuMuc && !(path.isAbsolute(t.thuMuc) && fs.existsSync(t.thuMuc) && fs.statSync(t.thuMuc).isDirectory())) return tl(res, 400, { loi: `Không thấy thư mục ${t.thuMuc}` }, cors);
    const id = randomBytes(16).toString('hex');   // tệp tải được bằng <video> từ trang bất kỳ, nên tên phải không đoán được
    viec.set(id, { trangThai: 'cho', nhatKy: [], cheDo: t.cheDo });
    hang.push({ id, thamSo: t, khoa }); chayTiep();
    return tl(res, 200, { id, truoc: hang.length - 1 }, cors);
  }
  if (u.pathname === '/lich' || u.pathname === '/lich/chay-ngay') {
    if (!req.headers['x-api-key']) return tl(res, 401, { loi: 'Thiếu khoá' }, cors);
    if (req.method === 'GET') return tl(res, 200, lichCongKhai(docLich()) || {}, cors);
    if (req.method !== 'POST') return tl(res, 405, { loi: 'Sai phương thức' }, cors);
    let than = ''; for await (const c of req) { than += c; if (than.length > 65536) return tl(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
    let t; try { t = JSON.parse(than || '{}'); } catch { return tl(res, 400, { loi: 'JSON hỏng' }, cors); }
    const loi = kiemLich(t); if (loi) return tl(res, 400, { loi }, cors);
    const l = { ...(docLich() || { daChay: [] }) };
    for (const k of CHO_LICH) if (t[k] !== undefined) l[k] = t[k];
    l.khoa = String(req.headers['x-api-key']);
    ghiLich(l);
    if (u.pathname === '/lich/chay-ngay') { if (!l.tuKhoa) return tl(res, 400, { loi: 'Thiếu từ khoá' }, cors); if (lichDangChay) return tl(res, 409, { loi: 'Lịch đang chạy' }, cors); void chayLich(l, null); }
    return tl(res, 200, lichCongKhai(docLich()), cors);
  }
  // Kho báo cáo của trang AI Research: mỗi bản ghi một tệp JSON trong kho/<bo|lich>/.
  const kh = tuTrang && /^\/kho\/(bo|lich)(?:\/([\w-]{1,80}))?$/.exec(u.pathname);
  if (kh) {
    const thu = path.join(THU, 'kho', kh[1]); fs.mkdirSync(thu, { recursive: true });
    if (req.method === 'GET' && !kh[2]) return tl(res, 200, fs.readdirSync(thu).filter((f) => f.endsWith('.json')).map((f) => { try { return JSON.parse(fs.readFileSync(path.join(thu, f), 'utf8')); } catch { return null; } }).filter(Boolean), cors);
    if (req.method === 'PUT' && !kh[2]) {
      const a = []; for await (const c of req) a.push(c);
      let v; try { v = JSON.parse(Buffer.concat(a).toString()); } catch { return tl(res, 400, { loi: 'Dữ liệu hỏng' }, cors); }
      if (!/^[\w-]{1,80}$/.test(String(v?.id || ''))) return tl(res, 400, { loi: 'Thiếu id' }, cors);
      fs.writeFileSync(path.join(thu, `${v.id}.json`), JSON.stringify(v)); return tl(res, 200, { ok: true }, cors);
    }
    if (req.method === 'DELETE' && kh[2]) { fs.rmSync(path.join(thu, `${kh[2]}.json`), { force: true }); return tl(res, 200, { ok: true }, cors); }
  }
  const dg = req.method === 'POST' && /^\/viec\/([0-9a-f]{32})\/dung$/.exec(u.pathname);
  if (dg) {
    const v = viec.get(dg[1]); if (!v) return tl(res, 404, { loi: 'Không có việc này' }, cors);
    const i = hang.findIndex((h) => h.id === dg[1]); if (i >= 0) hang.splice(i, 1);
    if (v.trangThai === 'cho' || v.trangThai === 'dang-chay') { v.trangThai = 'da-dung'; v.loi = 'Đã dừng'; const tt = tienTrinh.get(dg[1]); if (tt) try { process.kill(-tt.pid, 'SIGTERM'); } catch { tt.kill('SIGTERM'); } }
    return tl(res, 200, v, cors);
  }
  const m = /^\/viec\/([0-9a-f]{32})$/.exec(u.pathname);
  if (m) return viec.has(m[1]) ? tl(res, 200, viec.get(m[1]), cors) : tl(res, 404, { loi: 'Không có việc này' }, cors);
  const f = /^\/tep\/([0-9a-f]{32}\.mp4)$/.exec(u.pathname);
  if (f && fs.existsSync(path.join(RA, f[1]))) {
    const p = path.join(RA, f[1]); const n = fs.statSync(p).size;
    const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (r) { const a = +r[1], b = Math.min(r[2] ? +r[2] : n - 1, n - 1); if (a > b) { res.writeHead(416, { ...cors, 'Content-Range': `bytes */${n}` }); return res.end(); } res.writeHead(206, { ...cors, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': b - a + 1 }); return fs.createReadStream(p, { start: a, end: b }).pipe(res); }
    res.writeHead(200, { ...cors, 'Content-Type': 'video/mp4', 'Content-Length': n, 'Accept-Ranges': 'bytes' }); return fs.createReadStream(p).pipe(res);
  }
  tl(res, 404, { loi: 'Không có' }, cors);
  } catch (e) { if (!res.headersSent) tl(res, 500, { loi: 'Lỗi cầu nối' }, {}); }
});
if (!process.env.REVID_GOP) server.listen(CONG, '127.0.0.1', () => console.log(`ChannelCue · Dựng video: http://127.0.0.1:${CONG}`));
