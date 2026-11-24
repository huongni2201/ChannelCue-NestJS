import zlib from 'node:zlib';
// Dựng lại một video research thành video bán hàng mới.
// node dist/dung.mjs --url <link bài> --nen tiktok --nganh "máy lọc nước nóng lạnh" --noi-dau "nước tanh, phải đun, vác bình" [--anh a.jpg,b.jpg] [--ra ../ra.mp4]
//
// 1. tải video gốc + nhận dạng lời   2. cắt khung 2s/lần, AI phân loại từng khung
// 3. AI viết lời mới, cảnh "goc" chỉ được chọn trong đoạn đã xác nhận là SẢN PHẨM
// 4. clip Pexels: AI xem ảnh bìa, loại clip có máy/thương hiệu khác
// 5. giọng đọc từng câu → props.json → Remotion render
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const arg = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => (x.startsWith('--') ? [...a, [x.slice(2), all[i + 1]]] : a), []));
/** Tuỳ chỉnh lồng tiếng từ trang (đã kiểm ở cầu nối); phong đi vào cat như trang Lồng tiếng. */
const LT = (() => { try { return JSON.parse(arg.lt || '{}'); } catch { return {}; } })();
const { ngonNgu: _nn, phong: _ph, ...LT_DUNG } = LT; if (_ph > 1.01) LT_DUNG.cat = { phong: _ph };
const API_KEY = process.env.REVIDAPI_KEY;
if (!API_KEY || !arg.url) { console.error('Cần REVIDAPI_KEY và --url'); process.exit(1); }
const ROOT_DIR = 'https://revidapi.com';
const H = { 'X-API-Key': API_KEY, 'Content-Type': 'application/json' };
// Dùng lại engine đã cài trên máy khách (~/.revidapi/runtime.json): lồng tiếng, tạo ảnh/video AI.
const HOME = process.env.HOME || process.env.USERPROFILE;
const ENV = (() => { try { return JSON.parse(fs.readFileSync(`${HOME}/.revidapi/runtime.json`, 'utf8')); } catch { return {}; } })();
const PY = ENV.python || 'python3';
const ENGINE = ENV.engine || `${HOME}/.revidapi/engine`;
// Khung che phụ đề cũ do khách tự vẽ trên ảnh bìa (tỉ lệ 0..1). Có khung thì không để AI đoán.
const KHUNG_VE = (() => { try { return (JSON.parse(arg['vung-mo'] || '[]') || []).filter((k) => k.w > 0.01 && k.h > 0.01).slice(0, 8); } catch { return []; } })();
let MODE = arg['che-do'] || 'viet-lai';     // dich | viet-lai | tao-moi | tu-dong (nước ngoài → dịch, tiếng Việt → viết lại)
// Máy không có ffmpeg hệ thống thì đưa bản kèm Remotion cho engine.
const COMP = fs.readdirSync('node_modules/@remotion').find((d) => d.startsWith('compositor-'));
// ffmpeg của Remotion thiếu bộ lọc (boxblur, subtitles…) nên lồng tiếng dùng bản đầy đủ của imageio-ffmpeg; ffprobe mượn của Remotion, cần trỏ thư viện cùng thư mục.
const FF_DAY = (() => { try { return execFileSync(PY, ['-c', 'import imageio_ffmpeg as i;print(i.get_ffmpeg_exe())']).toString().trim(); } catch { return ''; } })();
const EXE = process.platform === 'win32' ? '.exe' : '';
const LIBRARY_DIR = COMP && path.resolve(`node_modules/@remotion/${COMP}`);
// Thư viện đi kèm ffprobe: macOS đọc DYLD_LIBRARY_PATH, Linux đọc LD_LIBRARY_PATH, Windows tìm DLL theo PATH.
const FF_ENV = COMP ? { FFMPEG: FF_DAY || `${LIBRARY_DIR}/ffmpeg${EXE}`, FFPROBE: `${LIBRARY_DIR}/ffprobe${EXE}`, DYLD_LIBRARY_PATH: LIBRARY_DIR, LD_LIBRARY_PATH: LIBRARY_DIR,
  ...(EXE ? { PATH: `${LIBRARY_DIR};${process.env.PATH}` } : {}) } : {};
const longTieng = (lenh, p) => {
  let ra;
  try { ra = execFileSync(PY, [`${ENGINE}/scripts/long_tieng.py`, lenh, Buffer.from(JSON.stringify(p)).toString('base64')], { cwd: ENGINE, env: { ...FF_ENV, ...process.env, REVIDAPI_KEY: API_KEY }, maxBuffer: 1 << 26 }).toString(); }
  catch (e) { ra = String(e.stdout || ''); }
  const j = JSON.parse(ra.trim().split('\n').pop() || '{}');
  if (!j.ok) throw new Error(`long_tieng ${lenh}: ${j.error || ra.slice(-300)}`);
  return j.data;
};
const taoAI = (kind, prompt, out) => { execFileSync(PY, [`${ENGINE}/scripts/revidapi_gen_media.py`, '--kind', kind, '--prompt', prompt, '--out', out, '--aspect', '9:16'], { cwd: ENGINE, env: { ...process.env, REVIDAPI_KEY: API_KEY, HV_IMAGE_API_KEY: process.env.HV_IMAGE_API_KEY || API_KEY, HV_VIDEO_API_KEY: process.env.HV_VIDEO_API_KEY || API_KEY }, stdio: ['ignore', 'ignore', 'inherit'] }); return out; };
const NEN = arg.nen || 'tiktok';
const MODEL_MAT = arg.model || 'gemini-3.8-flash';
const BUOC_KHUNG = 2;
const log = (...x) => console.log(`[${new Date().toISOString().slice(11, 19)}]`, ...x);
fs.mkdirSync('public/tu-lieu', { recursive: true });
fs.mkdirSync('tam/khung', { recursive: true });

const callApi = async (endpoint: string, body?: object) => {
  const r = await fetch(ROOT_DIR + endpoint, { method: body ? 'POST' : 'GET', headers: H, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${endpoint} ${r.status}: ${j?.error?.message || JSON.stringify(j).slice(0, 200)}`);
  return j;
};
const download = async (url, dich) => {
  const r = await fetch(url, /douyinvod|douyinpic|douyincdn/.test(url) ? { headers: { Referer: "https://www.douyin.com/", "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36" } } : undefined); // CDN Douyin trả 403 nếu thiếu Referer
  if (!r.ok) throw new Error(`tải ${url.slice(0, 80)} lỗi ${r.status}`);
  fs.writeFileSync(dich, Buffer.from(await r.arrayBuffer()));
  return dich;
};
// Ảnh AI đi thẳng cổng /v1/images/generations bằng khoá khách (engine cũ gọi ai.revidapi.com, khoá khách không hợp lệ ở đó).
const generateImage = async (prompt, out) => {
  const j = await callApi('/v1/images/generations', { model: arg['model-anh'] || 'gpt-image-2', prompt, size: '1024x1536', n: 1 });
  for (let t = 0; t < 60; t++) {
    const k = await callApi(j.poll);
    if (k.status === 'completed') return download(k.data[0].url, out);
    if (k.status === 'failed') throw new Error('Tạo ảnh lỗi: ' + (k.error?.message || k.error || ''));
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error('Tạo ảnh quá giờ');
};
// Gọi thẳng CLI bằng node đang chạy: Windows không chạy được 'npx' qua execFile.
const REMOTION = path.resolve('node_modules/@remotion/cli/remotion-cli.js');
const ffprobeGiay = (f) => Number(execFileSync(process.execPath, [REMOTION, 'ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString().trim());
const ffmpeg = (...a) => execFileSync(process.execPath, [REMOTION, 'ffmpeg', '-y', '-v', 'error', ...a]);
const b64 = (f) => `data:image/${/\.png$/i.test(f) ? 'png' : /\.webp$/i.test(f) ? 'webp' : 'jpeg'};base64,` + fs.readFileSync(f).toString('base64');

async function askAi(he, content, model = MODEL_MAT) {
  // Nguồn quá tải (503) thường kéo dài cả phút — chờ giãn dần 5s → 80s thay vì bỏ cuộc sau 15 giây.
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 5000 * 2 ** (attempt - 1)));
    try {
      const d = await callApi('/v1/chat/completions', { model, messages: [{ role: 'system', content: he }, { role: 'user', content: content }], response_format: { type: 'json_object' } });
      const t = d.choices[0].message.content;
      return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
    } catch (e) { log('AI lỗi, thử lại:', e.message.slice(0, 120)); }
  }
  throw new Error('AI không trả JSON hợp lệ sau 6 lần');
}

// ---------- 1. tải + lời thoại ----------
let mediaUrl: string | undefined;
if (arg['tep-goc'] && fs.existsSync(arg['tep-goc'])) { log('Dùng video gốc đã tải lúc vẽ khung'); fs.copyFileSync(arg['tep-goc'], 'public/goc.mp4'); }
else {
log('Tải video gốc');
const fetchFile = await callApi(/douyin\.com|iesdouyin/.test(arg.url) ? "/v1/douyin/download" : NEN === "tiktok" ? "/v1/tiktok/download" : "/v1/download", { url: arg.url }).catch(async (e) => {
  // tiktok/download từ chối nhiều video ngoài VN (400): lấy thẳng link H.264 từ chi tiết video
  const id = /\/video\/(\d+)/.exec(arg.url)?.[1];
  if (!id || !/tiktok\.com/.test(arg.url)) throw e;
  const v = (await callApi('/v1/tiktok/video', { aweme_id: id }))?.data?.aweme_detail?.video || {};
  const link = [v.play_addr_h264, v.play_addr, v.download_addr].map((x) => x?.url_list?.[0]).find(Boolean);
  if (!link) throw e;
  return { video_url: link };
});
mediaUrl = fetchFile.video_url;
await download(mediaUrl, 'public/goc.mp4');
}
const dai = ffprobeGiay('public/goc.mp4');
let khongLoi = false;   // đã nghe trên máy, chắc chắn chỉ có nhạc → khỏi gọi nhận dạng lời tốn credit
if (MODE === 'dich' || MODE === 'tu-dong') dich: {
  const ra = path.resolve(arg.ra || '../video-dich.mp4');
  log('Chế độ dịch: nghe lời trên máy');
  let doanGoc;
  try { doanGoc = longTieng('nghe', { video: path.resolve('public/goc.mp4'), ngonNgu: LT.ngonNgu || arg['ngon-ngu-goc'] || '' }).doan; }
  catch (e) {
    // Video chỉ có nhạc nền: tự động thì viết nội dung mới theo khung hình thay vì dừng.
    if (MODE === 'tu-dong' && /Không nghe được câu nào/.test(e.message)) { log('Video không có lời → tạo nội dung mới theo khung hình'); MODE = 'tao-moi'; khongLoi = true; break dich; }
    throw e;
  }
  // Dịch chỉ một chiều: video nước ngoài → tiếng Việt. Video vốn tiếng Việt thì dừng, khỏi tiêu credit giọng đọc.
  const mau = doanGoc.slice(0, 6).map((d) => d.chu).join(' ');
  const nn = await askAi('Đoán ngôn ngữ của đoạn lời. Trả {"ngon_ngu":"tên tiếng Việt","la_tieng_viet":true|false}', mau);
  if (nn.la_tieng_viet && MODE === 'tu-dong') { log('Video tiếng Việt → chuyển sang viết lại'); MODE = 'viet-lai'; break dich; }
  if (nn.la_tieng_viet) { log('Video đã là tiếng Việt — chế độ dịch chỉ dùng cho video nước ngoài. Hãy chọn "viết lại" hoặc "tạo mới".'); process.exit(2); }
  log(`Ngôn ngữ gốc: ${nn.ngon_ngu} → tiếng Việt`);
  const dich = await askAi(`Dịch từng đoạn phụ đề sang tiếng Việt, tự nhiên như người Việt nói, độ dài tương đương để đọc vừa khe thời gian. Trả {"doan":["..."]} đúng ${doanGoc.length} phần tử, cùng thứ tự.`, JSON.stringify(doanGoc.map((d) => d.chu)), arg['model-viet'] || 'gemini-3.8-flash');
  // Hai giọng: engine đã gắn `nguoi` theo cao độ (trầm = 1, cao = 2); khách chọn giọng cho người thứ hai.
  const giong2 = arg['giong-2'] ? String(arg['giong-2']) : '';
  const doan = doanGoc.map((d, i) => ({ ...d, chu: dich.doan[i] || d.chu, ...(giong2 && (d.nguoi || 1) >= 2 ? { giong: giong2, nguonGiong: 'revidapi' } : {}) }));
  if (giong2) log(`Hai giọng: ${doan.filter((d) => d.giong === giong2).length}/${doan.length} đoạn dùng giọng thứ hai`);
  // Tìm dải phụ đề in cứng của bản gốc trên 3 khung để làm mờ, tránh hai lớp chữ chồng nhau.
  const [rong, cao] = execFileSync(process.execPath, [REMOTION, 'ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', 'public/goc.mp4']).toString().trim().split(',').map(Number);
  fs.mkdirSync('tam/dich', { recursive: true });
  const image = arg['che-sub'] === '0' || KHUNG_VE.length ? [] : [0.3, 0.5, 0.7].map((t, k) => { const f = `tam/dich/k${k}.jpg`; ffmpeg('-ss', String(dai * t), '-i', 'public/goc.mp4', '-frames:v', '1', '-vf', 'scale=360:-2', f); return f; });
  const vung = !image.length ? { co: false } : await askAi('Ảnh là khung hình video dọc. Có phụ đề/chữ chạy in cứng (chữ thoại, không phải logo hay chữ trên sản phẩm) không? Nếu có, trả dải ngang bao trọn chữ đó trên MỌI ảnh, theo tỉ lệ chiều cao 0..1: {"co":true,"tren":0.7,"duoi":0.8}. Không có thì {"co":false}.', image.flatMap((f) => [{ type: 'image_url', image_url: { url: b64(f) } }]));
  const lamMo = KHUNG_VE.length ? KHUNG_VE.map((k) => ({ x: Math.round(k.x * rong), y: Math.round(k.y * cao), rong: Math.round(k.w * rong), cao: Math.round(k.h * cao) })) : vung.co && vung.duoi > vung.tren ? { x: 0, y: Math.max(0, Math.round((vung.tren - 0.02) * cao)), rong, cao: Math.round((vung.duoi - vung.tren + 0.04) * cao) } : null;
  log(KHUNG_VE.length ? `Làm mờ ${KHUNG_VE.length} khung khách vẽ` : lamMo ? `Làm mờ phụ đề cũ ở dải y=${lamMo.y}…${lamMo.y + lamMo.cao}` : 'Bản gốc không có phụ đề in cứng');
  log(`Dịch ${doan.length} đoạn — lồng tiếng`);
  longTieng('dung', { video: path.resolve('public/goc.mp4'), doan, dauRa: ra, giong: String(arg.giong || 9019), nguonGiong: 'revidapi', chenPhuDe: true, giuNhac: true, lamMo, latNgang: arg['lat-ngang'] === '1', ...LT_DUNG });
  log(`Xong ${ra}: ${ffprobeGiay(ra).toFixed(1)}s`);
  process.exit(0);
}
log(`Video gốc ${dai.toFixed(1)}s — nhận dạng lời`);
const nhoLoi = `tam/loi-${Buffer.from(arg.url).toString('base64url').slice(-40)}.txt`;
let loiGoc = fs.existsSync(nhoLoi) ? fs.readFileSync(nhoLoi, 'utf8') : '';
if (!loiGoc && !khongLoi && mediaUrl) try {
  const j = await callApi('/v1/media/transcribe', { media_url: mediaUrl, include_segments: true, language: arg.lang || 'vi' });
  for (let k = 0; k < 120 && !loiGoc; k++) {
    await new Promise((x) => setTimeout(x, 5000));
    const s = await callApi('/v1/jobs/status', { job_id: j.job_id });
    const r = s?.response?.response?.response;
    if (s?.response?.job_status === 'done' && r) loiGoc = (r.segments || []).map((x) => `[${Math.round(x.start)}]${x.text.trim()}`).join(' ');
    if (s?.response?.job_status === 'failed') break;
  }
} catch (e) { log('Không nhận dạng được lời, dựng theo hình:', e.message); }
if (loiGoc) fs.writeFileSync(nhoLoi, loiGoc);

// ---------- 2. phân loại khung ----------
// bản ffmpeg kèm Remotion không có bộ lọc fps, nên lấy nhịp khung bằng -r
// Dọn khung của lượt trước: còn sót là phân loại lẫn khung video cũ (từng ra "máy hơ gel" trong video bánh).
for (const f of fs.readdirSync('tam/khung')) fs.rmSync('tam/khung/' + f, { force: true });
ffmpeg('-i', 'public/goc.mp4', '-vf', 'scale=180:-2', '-r', String(1 / BUOC_KHUNG), '-q:v', '6', 'tam/khung/%03d.jpg');
const khung = fs.readdirSync('tam/khung').filter((f) => f.endsWith('.jpg')).sort();
log(`Phân loại ${khung.length} khung`);
const CLASSIFICATION = `Bạn phân loại khung hình video. Ngành: ${arg.nganh}. Với MỖI khung trả: {"t":<giây>,"loai":"san_pham"|"nguoi"|"khac","mo_ta":"<8-12 chữ: thấy gì>","ro":true|false}.
- "san_pham": sản phẩm chiếm phần chính, hoặc cận cảnh tay/ly đang dùng sản phẩm; KHÔNG thấy mặt người (lưng/tóc/vai người cũng tính là "nguoi").
- "ro": false nếu mờ, rung, tối, bị che.
Trả {"khung":[...]} đủ số khung theo đúng giây được ghi.`;
const classify = [];
for (let n = 0; n < khung.length; n += 20) {
  const nhom = khung.slice(n, n + 20);
  const nd = nhom.flatMap((f, k) => [{ type: 'text', text: `giây ${(n + k) * BUOC_KHUNG}` }, { type: 'image_url', image_url: { url: b64('tam/khung/' + f) } }]);
  classify.push(...(await askAi(CLASSIFICATION, nd)).khung);
}
// Gom các khung san_pham + ro liền nhau thành đoạn dùng được (cắt lùi 0.3s hai đầu cho chắc).
const doan = [];
// Làm lại: mọi quãng gốc không có người đều cắt dùng được (cả cảnh màn hình, đồ vật), không riêng cảnh sản phẩm.
const LAM_LAI = arg.kieu === 'lam-lai' || (MODE === 'viet-lai' && !arg.kieu); // link dán tay tiếng Việt = làm lại đúng video đó
const tot = new Set(classify.filter((k) => (LAM_LAI ? k.loai !== 'nguoi' : k.loai === 'san_pham') && k.ro !== false).map((k) => Math.round(k.t)));
for (let t = 0; t <= dai; t += BUOC_KHUNG) {
  if (!tot.has(t)) continue;
  const cuoi = doan[doan.length - 1];
  if (cuoi && cuoi.den === t) cuoi.den = t + BUOC_KHUNG;
  else doan.push({ tu: t, den: t + BUOC_KHUNG, mo_ta: classify.find((k) => Math.round(k.t) === t)?.mo_ta });
}
// Kiểm lại từng đoạn ở nhịp 0,5 giây: khung 2 giây bỏ sót người bước vào hình. Chỉ giữ phần liền mạch toàn sản phẩm,
// rồi chia đoạn dài thành khúc ≤3,5 giây để mỗi cảnh một khúc khác nhau.
const KIEM = `Mỗi ảnh là một khung trong video ngành ${arg.nganh}. Với MỖI ảnh trả {"k":<số thứ tự>,"ok":true|false}. ok=true CHỈ khi ${LAM_LAI ? 'chủ thể là đồ vật/màn hình/sản phẩm/tay' : 'sản phẩm hoặc tay/ly đang dùng sản phẩm là chủ thể'}, KHÔNG thấy mặt, đầu, tóc, lưng hay thân người, hình không mờ. Trả {"khung":[...]}`;
const dungDuoc = [];
const SEGMENTS = 3.5;
// Làm lại: cắt đúng chỗ chuyển cảnh của video gốc (mỗi khúc = một shot nguyên vẹn), không chặt đều giây làm khúc dính nửa cảnh trước nửa cảnh sau.
const transition = [];
if (LAM_LAI) {
  // ffmpeg của Remotion không có bộ lọc select/fps — tự so khung xám 32×32 ở nhịp 10 khung/giây, chỗ nhảy vọt là chỗ cắt.
  fs.rmSync('tam/xam', { recursive: true, force: true }); fs.mkdirSync('tam/xam', { recursive: true });
  ffmpeg('-i', 'public/goc.mp4', '-r', '10', '-vf', 'scale=32:32', '-pix_fmt', 'gray', '-an', 'tam/xam/%04d.png');
  const xam = (f) => { const b = fs.readFileSync(f); let p = 8, w = 0, h = 0; const id = [];
    while (p < b.length) { const l = b.readUInt32BE(p), t = b.toString('ascii', p + 4, p + 8); if (t === 'IHDR') { w = b.readUInt32BE(p + 8); h = b.readUInt32BE(p + 12); } if (t === 'IDAT') id.push(b.subarray(p + 8, p + 8 + l)); p += 12 + l; }
    const r = zlib.inflateSync(Buffer.concat(id)), o = Buffer.alloc(w * h);
    for (let y = 0; y < h; y++) { const ft = r[y * (w + 1)]; for (let x = 0; x < w; x++) { const v = r[y * (w + 1) + 1 + x], a = x ? o[y * w + x - 1] : 0, u = y ? o[(y - 1) * w + x] : 0, c = x && y ? o[(y - 1) * w + x - 1] : 0;
      const pp = a + u - c, q = ft === 1 ? a : ft === 2 ? u : ft === 3 ? (a + u) >> 1 : ft === 4 ? (Math.abs(pp - a) <= Math.abs(pp - u) && Math.abs(pp - a) <= Math.abs(pp - c) ? a : Math.abs(pp - u) <= Math.abs(pp - c) ? u : c) : 0;
      o[y * w + x] = (v + q) & 255; } }
    return o; };
  const px = fs.readdirSync('tam/xam').sort().map((f) => xam('tam/xam/' + f));
  const lech = px.map((f, k) => k ? f.reduce((s, v, i) => s + Math.abs(v - px[k - 1][i]), 0) / f.length : 0);
  lech.forEach((v, k) => { if (v >= 20 && v > 2 * lech[k - 1] && (!transition.length || k / 10 - transition.at(-1) > 0.5)) transition.push(k / 10); });
  log(`Chỗ chuyển cảnh gốc: ${transition.map((t) => t.toFixed(1)).join(', ') || 'không có'}`);
}
const splitSegments = (x0, het) => {
  if (!LAM_LAI) { const r = []; for (let x = x0; het - x >= 1.2; x += SEGMENTS) r.push([x, Math.min(x + SEGMENTS, het)]); return r; }
  const moc = [x0, ...transition.filter((t) => t > x0 + 0.3 && t < het - 0.3), het], r = [];
  for (let k = 0; k + 1 < moc.length; k++) {
    const a = k ? moc[k] + 0.1 : moc[k], b = k + 2 < moc.length ? moc[k + 1] - 0.1 : moc[k + 1];
    if (b - a < 1) continue;
    if (b - a > 5) { const g = (a + b) / 2; r.push([a, g], [g, b]); } else r.push([a, b]);
  }
  return r;
};
for (const d of doan) {
  const tu = Math.max(0, d.tu - BUOC_KHUNG / 2), den = Math.min(dai, d.den + BUOC_KHUNG / 2);
  const thu = `tam/kiem-${tu}`;
  fs.rmSync(thu, { recursive: true, force: true }); fs.mkdirSync(thu, { recursive: true });
  ffmpeg('-ss', String(tu), '-i', 'public/goc.mp4', '-t', String(den - tu), '-vf', 'scale=180:-2', '-r', '2', '-q:v', '6', `${thu}/%03d.jpg`);
  const image = fs.readdirSync(thu).sort();
  // Làm lại: phân loại đã loại cảnh có người; lượt kiểm 0,5s từng loại nhầm 3/6 shot laptop — tin chỗ chuyển cảnh.
  const kq = LAM_LAI ? [] : (await askAi(KIEM, image.flatMap((f, k) => [{ type: 'text', text: `#${k}` }, { type: 'image_url', image_url: { url: b64(`${thu}/${f}`) } }]))).khung;
  const ok = image.map((_, k) => LAM_LAI || kq.find((x) => x.k === k)?.ok === true);
  let a = -1;
  for (let k = 0; k <= ok.length; k++) {
    if (k < ok.length && ok[k]) { if (a < 0) a = k; continue; }
    if (a >= 0) {
      // bỏ nửa giây đầu cuối mỗi khúc để không dính khung chuyển
      for (const [x, y] of splitSegments(tu + a * 0.5 + 0.25, tu + k * 0.5 - 0.25))
        dungDuoc.push({ id: dungDuoc.length, tu: +x.toFixed(2), den: +y.toFixed(2), giay: +(y - x).toFixed(1), mo_ta: classify.reduce((m, f) => Math.abs(f.t - (x + y) / 2) < Math.abs(m.t - (x + y) / 2) ? f : m, classify[0])?.mo_ta || d.mo_ta });
      a = -1;
    }
  }
}
log(`Đoạn sản phẩm đã kiểm 0,5s: ${dungDuoc.map((d) => `#${d.id} ${d.tu}-${d.den} ${d.mo_ta}`).join(' | ') || 'không có'}`);

// Ảnh sản phẩm khách đưa (tuỳ chọn) — dùng như cảnh "anh".
const customerFiles = [...(arg.anh ? arg.anh.split(',') : []),
  ...(arg['thu-muc'] ? fs.readdirSync(arg['thu-muc'], { recursive: true }).map(String).filter((f) => !path.basename(f).startsWith('.')).map((f) => path.join(arg['thu-muc'], f)) : [])];
// Tài liệu sản phẩm (tên, giá, tính năng) — kịch bản chỉ được lấy sự thật và giá từ đây.
const productDocs = customerFiles.filter((f) => /\.(txt|md|csv|json)$/i.test(f)).map((f) => `--- ${path.basename(f)}\n${fs.readFileSync(f, 'utf8').slice(0, 6000)}`).join('\n').slice(0, 20000);
const customerImages = customerFiles.filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).map((f, i) => {
  const dich = `public/tu-lieu/anh-${i}${path.extname(f)}`;
  fs.copyFileSync(f, dich);
  return { id: i, hinh: dich.replace('public/', '') };
});
const hasCustomerImages = customerImages.length > 0 || customerFiles.some((f) => /\.(mp4|mov|m4v|webm)$/i.test(f));
const TEXT_ZONE = 'Ảnh là khung hình video dọc. Có chữ in cứng (phụ đề, tiêu đề, giá, tên shop — không tính chữ in trên thân sản phẩm) không? Nếu có, trả MỌI dải ngang chứa chữ đó trên các ảnh, theo tỉ lệ 0..1 của chiều cao (tren/duoi) và chiều rộng (trai/phai, ôm sát chữ), kèm chữ gốc và bản dịch tiếng Việt ngắn gọn cùng ý: {"co":true,"dai":[{"tren":0.1,"duoi":0.2,"trai":0.05,"phai":0.4,"chu":"what I ordered","viet":"Ảnh đặt"}]}. Không có thì {"co":false}.';
// Video TikTok hay có chữ in sẵn của shop: tìm dải chữ để làm mờ, khỏi chồng lên phụ đề mới.
async function daiChu(file, name) {
  if (name === 'goc' && KHUNG_VE.length) return KHUNG_VE.map((k) => ({ tren: k.y, duoi: Math.min(1, k.y + k.h), trai: k.x, phai: Math.min(1, k.x + k.w) }));
  const g = ffprobeGiay(file);
  const image = [0.2, 0.5, 0.8].map((t, k) => { const a = `tam/chu-${name}-${k}.jpg`; ffmpeg('-ss', String(g * t), '-i', file, '-frames:v', '1', '-vf', 'scale=360:-2', a); return a; });
  const v = await askAi(TEXT_ZONE, image.map((a) => ({ type: 'image_url', image_url: { url: b64(a) } }))).catch(() => ({}));
  return v.co ? (v.dai || []).filter((d) => d.duoi > d.tren).map((d) => ({ tren: Math.max(0, d.tren - 0.02), duoi: Math.min(1, d.duoi + 0.02), ...(LAM_LAI && d.phai > d.trai ? { trai: Math.max(0.15, d.trai - 0.03), phai: Math.min(0.85, d.phai + 0.03), viet: String(d.viet || '').replace(/[^\p{L}\p{N} ,.!?]/gu, '').slice(0, 30) } : {}) })) : [];
}
// Video gốc là nguồn chính để edit lại. Chỉ bỏ đoạn của nó khi sản phẩm trong đó là hàng KHÁC hàng của khách.
if (dungDuoc.length && hasCustomerImages) {
  const mau = [...dungDuoc.slice(0, 3).map((d, k) => { const a = `tam/so-goc-${k}.jpg`; ffmpeg('-ss', String((d.tu + d.den) / 2), '-i', 'public/goc.mp4', '-frames:v', '1', '-vf', 'scale=300:-2', a); return a; })];
  const sp = customerImages.slice(0, 2).map((a) => 'public/' + a.hinh);
  const v = sp.length ? await askAi('Nhóm ảnh A là khung video, nhóm B là ảnh sản phẩm của người bán. Sản phẩm trong A có CÙNG loại và cùng mẫu/thương hiệu với B không (khác màu vẫn tính là cùng)? Trả {"cung":true|false,"ly_do":"..."}',
    [{ type: 'text', text: 'Nhóm A:' }, ...mau.map((a) => ({ type: 'image_url', image_url: { url: b64(a) } })), { type: 'text', text: 'Nhóm B:' }, ...sp.map((a) => ({ type: 'image_url', image_url: { url: b64(a) } }))]).catch(() => ({ cung: true })) : { cung: true };
  if (v.cung === false) { dungDuoc.length = 0; log('Sản phẩm trong video gốc khác hàng của khách — chỉ dùng hình của khách:', v.ly_do || ''); }
}
if (dungDuoc.length) {
  const mo = await daiChu('public/goc.mp4', 'goc');
  dungDuoc.forEach((d) => Object.assign(d, { tep: 'goc.mp4', mo }));
  log(`Giữ ${dungDuoc.length} đoạn của video gốc${mo.length ? `, làm mờ ${mo.length} dải chữ` : ''}`);
}
const daiGoc = ffprobeGiay('public/goc.mp4');
for (const [i, f] of customerFiles.filter((x) => /\.(mp4|mov|m4v|webm)$/i.test(x)).entries()) {
  // Khách hay để chính video gốc trong thư mục: trùng thì bỏ, không thì một video bị dựng hai lần.
  if (path.basename(f).includes(String(arg.url).match(/(\d{15,})/)?.[1] || '#') || Math.abs(ffprobeGiay(f) - daiGoc) < 0.15) { log(`Bỏ ${path.basename(f)}: trùng video gốc`); continue; }
  const dich = `public/tu-lieu/khach-${i}${path.extname(f)}`;
  fs.copyFileSync(f, dich);
  const g = ffprobeGiay(dich);
  const mo = await daiChu(dich, `khach-${i}`);
  log(`Video khách ${path.basename(f)}: ${mo.length ? `làm mờ ${mo.length} dải chữ` : 'không có chữ in sẵn'}`);
  // Video của chính khách coi là sạch: chỉ chia khúc, không lọc người.
  const khuc = [];
  for (let x = 0.2; g - x >= 1.5; x += 3.5) khuc.push({ tu: +x.toFixed(2), den: +Math.min(x + 3.5, g - 0.1).toFixed(2) });
  // Mô tả từng khúc để kịch bản ghép đúng lời (bước hướng dẫn, cận bóng đèn, tay đặt vào máy…) thay vì chọn mù.
  const giua = khuc.map((k, n) => { const a = `tam/khach-${i}-k${n}.jpg`; ffmpeg('-ss', String((k.tu + k.den) / 2), '-i', dich, '-frames:v', '1', '-vf', 'scale=240:-2', a); return a; });
  const mt = await askAi('Mỗi ảnh là một khúc video sản phẩm. Với MỖI ảnh trả {"k":<số>,"mo_ta":"<8-14 chữ: thấy gì, đang làm thao tác gì>"}. Bỏ qua chữ in trên hình. Trả {"khuc":[...]}',
    giua.flatMap((a, n) => [{ type: 'text', text: `#${n}` }, { type: 'image_url', image_url: { url: b64(a) } }])).catch(() => ({ khuc: [] }));
  khuc.forEach((k, n) => dungDuoc.push({ id: dungDuoc.length, ...k, mo_ta: mt.khuc?.find((x) => x.k === n)?.mo_ta || `video sản phẩm ${path.basename(f)}`, tep: dich.replace('public/', ''), mo }));
}

// ---------- 3. kịch bản ----------
// Mỗi kiểu một khung kể riêng, để một sản phẩm ra nhiều video không nhàm. Bằng chứng nỗi đau lấy từ trang Nghiên cứu.
const VIDEO_STYLES = {
  'lam-lai': 'LÀM LẠI video gốc: đi ĐÚNG thứ tự và nhịp cảnh của DÒNG THỜI GIAN video gốc (hook giống ý hook gốc, cùng số ý, cùng cách chốt). Mỗi cảnh mới ứng với một quãng của video gốc: quãng sản phẩm → "goc" đúng đoạn đó; quãng có người/đời sống → pexels với can_thay tả lại đúng cảnh gốc (không mặt người thật trong video gốc). Lời viết lại ý của lời gốc cùng quãng giây.',
  'noi-dau': 'hook 3 giây bằng nỗi đau → 2 cảnh khuếch đại nỗi đau → giải pháp là CHÍNH sản phẩm → 3-4 cảnh tính năng giải đúng nỗi đau đó → kêu gọi nhắn tin.',
  'huong-dan': 'video HƯỚNG DẪN: hook "làm sao để…" gắn nỗi đau → 4-5 bước dùng sản phẩm đánh số "Bước 1…", mỗi bước một cảnh thao tác thật → 1 mẹo nhỏ → kêu gọi lưu video và nhắn tin. Không có cảnh pexels trừ cảnh hook.',
  'so-sanh': 'video SO SÁNH: hook "loại thường vs loại này" → 3-4 cặp tiêu chí (chỉ thông số có trong tài liệu, không nêu tên hãng khác) mỗi cặp: một câu về loại thường (cảnh pexels/đời sống) rồi một câu về sản phẩm (cảnh sản phẩm) → chốt giá → kêu gọi.',
  'truoc-sau': 'video TRƯỚC/SAU: hook cảnh "trước" (vấn đề) → quá trình dùng sản phẩm 3-4 cảnh → kết quả "sau" → giá → kêu gọi. Chỉ nói kết quả mà tài liệu/hình chứng minh được.',
  'review': 'video REVIEW như người dùng thật kể: hook "dùng thử … và đây là cảm nhận" → mở hộp/cầm máy → 3 điểm thích (tính năng có trong tài liệu) → 1 điểm cần biết trung thực (vd kích thước, cách dùng) → giá → kêu gọi.',
  'hoi-dap': 'video HỎI ĐÁP: hook "3 câu khách hay hỏi trước khi mua" → 3 cặp hỏi–đáp, câu hỏi lấy từ nỗi đau/bình luận được cung cấp, câu trả lời CHỈ dùng tài liệu → kêu gọi để lại câu hỏi.',
  'khuyen-mai': 'video KHUYẾN MÃI ngắn, nhịp nhanh: hook giá/ưu đãi → 3-4 tính năng nhanh → nhắc lại giá gốc và giá bán đúng tài liệu → kêu gọi đặt ngay. Không bịa hạn chót hay quà tặng.',
  'cau-chuyen': 'video CÂU CHUYỆN: một nhân vật (thợ nail/người dùng) gặp nỗi đau trong một tình huống cụ thể → bước ngoặt tìm ra sản phẩm → cuộc sống sau đó → kêu gọi. Kể ngôi thứ nhất, tự nhiên.',
  'meme': 'video HÀI/MEME: tình huống quen thuộc gây cười về nỗi đau → twist bằng sản phẩm → kêu gọi tag bạn bè. Giọng vui, không hứa con số.',
};
const KIEU = VIDEO_STYLES[arg.kieu] ? arg.kieu : 'lam-lai';
const GOC_ND = arg['goc-noi-dung'] || '';
log(`Viết kịch bản kiểu ${KIEU}`);
const KICH_BAN = `Bạn là biên tập video TikTok bán hàng. Viết video MỚI 35-45 giây, tiếng Việt, ngành: ${arg.nganh}.
Nỗi đau khách: ${arg.noi_dau || arg['noi-dau'] || 'tự suy từ video gốc'}.
${GOC_ND ? `Góc nội dung và bằng chứng từ nghiên cứu mạng xã hội (dùng đúng ý này, có thể dùng lại cách nói của khách thật nhưng không chép tên người): ${GOC_ND}\n` : ''}
${productDocs ? 'Sản phẩm cần bán là sản phẩm trong TÀI LIỆU SẢN PHẨM bên dưới, không phải sản phẩm trong video gốc. Tên, giá, tính năng, khuyến mãi CHỈ lấy từ tài liệu; tài liệu không ghi thì không nói.' : ''}${hasCustomerImages ? ' Video gốc chỉ để học cách kể; mọi cảnh sản phẩm dùng ảnh/video của khách.' : ''}
${MODE === 'tao-moi' ? 'Chọn góc kể chuyện KHÁC HẲN video gốc (ví dụ so sánh trước/sau, 3 lý do, kể chuyện một gia đình), chỉ giữ sự thật về sản phẩm. ' : 'Giữ mạch ý của video gốc nhưng viết lại bằng lời mới. '}Không chép nguyên văn video gốc, không nêu tên hãng/người trong video gốc, không hứa điều video gốc không chứng minh.
Cấu trúc: ${VIDEO_STYLES[KIEU]} Sản phẩm là CHÍNH sản phẩm trong tài liệu/đoạn sản phẩm; tính năng chỉ lấy thứ thấy được trong đoạn sản phẩm hoặc ghi trong tài liệu.
Nguồn hình mỗi cảnh:
- {"nguon":"goc","doan":<id>} — CHỈ dùng id trong danh sách đoạn sản phẩm. Mọi cảnh nói về sản phẩm/tính năng PHẢI là "goc"${customerImages.length ? ' hoặc "anh"' : ''}, lời phải khớp mô tả đoạn.
${customerImages.length ? `- {"nguon":"anh","anh":<id 0..${customerImages.length - 1}>} — ảnh sản phẩm của khách (xem kèm, mỗi ảnh có nhãn #anh id). Chọn ảnh có nội dung khớp lời cảnh; không ghép lời về máy A với ảnh chỉ có món B.\n` : ''}- {"nguon":"pexels","tu_khoa":"<tiếng Anh, 2-4 từ>","can_thay":"<mô tả cảnh cần>"} — CHỈ cho cảnh nỗi đau/đời sống, không bao giờ cho cảnh sản phẩm.
Mỗi cảnh có thêm "vai":"noi_dau"|"san_pham"|"cta". ${LAM_LAI ? 'Cảnh nào cũng ưu tiên goc (kể cả noi_dau, vì đoạn gốc chính là nỗi đau đang được kể); TỐI ĐA 2 cảnh pexels cả video. Mỗi đoạn gốc là MỘT shot nguyên; đi lần lượt đoạn 0,1,2… đúng thứ tự, mỗi đoạn một cảnh. Lời cảnh goc dài tối đa (giay × 3,5) chữ để đọc vừa hết shot, và nói đúng thứ đang thấy trong shot (shot thông số → nói thông số; shot đang dùng → nói lúc dùng), nối vào nỗi đau/góc nội dung nghiên cứu được, không viết khuôn chung;' : 'Cảnh noi_dau LUÔN là pexels;'} cảnh san_pham/cta LUÔN là goc${customerImages.length ? ' hoặc anh' : ''}.
${arg['xung-ho'] ? `Xưng hô: người nói xưng "${arg['xung-ho'].split('—')[0].trim()}", gọi người xem là "${(arg['xung-ho'].split('—')[1] || '').trim()}" — dùng nhất quán mọi câu, kể cả câu nói về tiệm/shop (không chuyển sang "em", "mình", "tôi", không tự gọi mình bằng tên tiệm).\n` : ''}${arg['van-phong'] ? `Văn phong: ${arg['van-phong']}\n` : ''}${productDocs && !hasCustomerImages ? 'Khách chưa gửi hình sản phẩm: đoạn video gốc chỉ là hình minh hoạ chung, lời trên đó KHÔNG được nói "đây là bánh/mã/size X của tiệm". ' : ''}Chỉ nêu cam kết, chính sách, giá có NGUYÊN VĂN trong tài liệu sản phẩm; không tự hứa thêm (vd "y hệt ảnh", "bao đổi") nếu tài liệu không ghi. Mỗi câu 8-15 chữ, đọc tự nhiên. ${LAM_LAI ? `${Math.max(5, Math.min(13, dungDuoc.length + customerImages.length + 2))} cảnh` : '11-13 cảnh'}. MỖI đoạn chỉ dùng MỘT lần, tuyệt đối không lặp. Ưu tiên đoạn của video gốc (tep goc.mp4) — đó là video đang được edit lại. Lời cảnh goc phải khớp mô tả đoạn đó.${new Set(dungDuoc.filter((d) => d.tep).map((d) => d.tep)).size > 1 ? ' Dùng đủ MỌI video của khách, mỗi video ít nhất 2 đoạn.' : ''}
Trả DUY NHẤT {"phan_tich":"<3 câu về video gốc>","canh":[{"loi":"...", ...nguồn}]}`;
const kb = await askAi(KICH_BAN, [{ type: 'text', text: `${productDocs ? `TÀI LIỆU SẢN PHẨM:\n${productDocs}\n\n` : ''}Đoạn sản phẩm${hasCustomerImages ? ' (video của khách)' : ' trong video gốc'}:\n${JSON.stringify(dungDuoc)}\n\nLời video gốc (nhận dạng tự động, có lỗi, [giây]):\n${loiGoc || '(không có)'}\n\nDÒNG THỜI GIAN video gốc (mỗi ${BUOC_KHUNG}s một khung):\n${classify.map((k) => `[${k.t}s] ${k.loai}: ${k.mo_ta}`).join('\n')}` }, ...khung.filter((_, k) => k % Math.max(1, Math.ceil(khung.length / 12)) === 0).slice(0, 12).flatMap((f) => [{ type: 'text', text: `khung gốc giây ${khung.indexOf(f) * BUOC_KHUNG}` }, { type: 'image_url', image_url: { url: b64('tam/khung/' + f) } }]), ...customerImages.slice(0, 12).flatMap((a) => [{ type: 'text', text: `#anh ${a.id}` }, { type: 'image_url', image_url: { url: b64('public/' + a.hinh) } }])]);
// AI hay lồng nguồn thành object {"nguon":{"nguon":"pexels",...}} — làm phẳng trước khi dùng.
for (const c of kb.canh) if (c.nguon && typeof c.nguon === 'object') { const n = c.nguon; delete c.nguon; Object.assign(c, n); }
// Kiểm cứng lời: xưng hô lệch (kể cả tự gọi bằng tên tiệm) và lời hứa tài liệu không ghi — viết lại riêng các câu sai.
{
  const [toi, ban] = (arg['xung-ho'] || '').split('—').map((x) => x.trim());
  const name = (productDocs.match(/(?:Tiệm|Shop|Cửa hàng)\s+[^\n,.:]+?\s+(\p{Lu}\p{Ll}+)/u) || [])[1];
  // Tên tiệm đứng một mình (không có "Tiệm/bánh" phía trước) là đang tự xưng bằng tên.
  const tuXung = ['em', 'mình', 'tôi', 'tớ', ...(name ? [`(?<!(?:tiệm|bánh|shop|nhà) )${name}`] : [])].filter((x) => !toi || x !== toi.toLowerCase());
  const saiXung = toi ? new RegExp(`(^|[^\\p{L}])(${tuXung.join('|')})(?=[^\\p{L}]|$)`, 'iu') : null;
  const HUA = ['y chang', 'y hệt', 'giống hệt', 'giống 100%', 'bao đổi', 'hoàn tiền', 'ưu đãi', 'khuyến mãi', 'giảm giá', 'quà tặng', 'không bao giờ', 'cam kết 100', 'haha', 'hihi'].filter((h) => !productDocs.toLowerCase().includes(h));
  const hua = (l) => HUA.find((h) => l.toLowerCase().includes(h));
  // Không có hình của khách thì cảnh video gốc là bánh tiệm khác — không được nhận là của mình.
  const nhanVo = (c) => !hasCustomerImages && c.nguon === 'goc' && /(đây là|này là|do (anh|tiệm|nhà)|(anh|tiệm|nhà \p{L}+) làm)/iu.test(c.loi);
  const sai = (l, c) => (saiXung && saiXung.test(l)) || hua(l) || (c && nhanVo(c));
  for (let attempt = 0; attempt < 2; attempt++) {
    const lech = kb.canh.map((c, i) => [i, c.loi]).filter(([i, l]) => sai(l, kb.canh[i]));
    if (!lech.length) break;
    log(`Sửa ${lech.length} câu: ${lech.map(([i, l]) => `#${i} ${hua(l) ? `hứa "${hua(l)}"` : nhanVo(kb.canh[i]) ? 'nhận bánh gốc là của tiệm' : 'xưng hô'}`).join(', ')}`);
    const sua = await askAi(`Viết lại từng câu, giữ ý, độ dài, văn phong.${toi ? ` Người nói xưng "${toi}" (không xưng em/mình/tôi, không tự gọi bằng tên tiệm), gọi người xem là "${ban}".` : ''} Bỏ mọi lời hứa/ưu đãi (${HUA.join(', ')}) vì tài liệu sản phẩm không ghi; không viết tiếng cười kiểu haha; câu đặt trên hình video gốc không được nhận sản phẩm trong hình là của shop (chỉ nói chung về sản phẩm/nỗi lo); câu kêu gọi chỉ nói đúng loại sản phẩm đang bán. Trả {"cau":["..."]} đúng ${lech.length} phần tử.`, JSON.stringify(lech.map(([, l]) => l)));
    lech.forEach(([i], k) => { if (sua.cau?.[k]) kb.canh[i].loi = sua.cau[k]; });
  }
  // Làm lại: lời dài hơn shot thì video phải chậm/lặp lại shot — rút câu cho vừa (≈3,3 chữ/giây).
  if (LAM_LAI) for (let attempt = 0; attempt < 2; attempt++) {
    const tran = (c) => Math.max(5, Math.round((dungDuoc.find((d) => d.id === c.doan)?.giay || 2) * 3.3) + 1);
    const dai = kb.canh.map((c, i) => [i, c]).filter(([, c]) => c.nguon === 'goc' && c.loi.split(/\s+/).length > tran(c));
    if (!dai.length) break;
    log(`Rút ${dai.length} câu cho vừa shot: ${dai.map(([i, c]) => `#${i} ${c.loi.split(/\s+/).length}>${tran(c)} chữ`).join(', ')}`);
    const sua = await askAi(`Rút gọn từng câu, giữ ý chính và số liệu, giữ xưng hô và văn phong; câu thứ k không quá số chữ ghi kèm. Trả {"cau":["..."]} đúng ${dai.length} phần tử.`, JSON.stringify(dai.map(([, c]) => ({ cau: c.loi, toi_da_chu: tran(c) }))));
    dai.forEach(([i], k) => { if (sua.cau?.[k]) kb.canh[i].loi = sua.cau[k]; });
  }
}
// Làm lại: quá 2 cảnh pexels thì đổi sang đoạn gốc chưa dùng, hết đoạn thì bỏ cảnh.
if (LAM_LAI) {
  const daGan = new Set(kb.canh.filter((c) => c.nguon === 'goc').map((c) => c.doan));
  let px = 0;
  kb.canh = kb.canh.filter((c) => {
    if (c.nguon !== 'pexels' || ++px <= 2) return true;
    const d = dungDuoc.find((x) => !daGan.has(x.id));
    if (!d) return false;
    daGan.add(d.id); Object.assign(c, { nguon: 'goc', doan: d.id }); return true;
  });
  // giữ đúng thứ tự dòng thời gian gốc: cảnh goc thứ n lấy đoạn thứ n
  const ids = kb.canh.filter((c) => c.nguon === 'goc').map((c) => c.doan).filter((x) => dungDuoc.some((d) => d.id === x)).sort((x, y) => x - y);
  kb.canh.filter((c) => c.nguon === 'goc').forEach((c, k) => { if (k < ids.length) c.doan = ids[k]; });
}
// Kiểm cứng: cảnh goc phải trỏ đúng đoạn hợp lệ, không thì đổi sang đoạn chưa dùng.
const daDungDoan = new Set();
for (const c of kb.canh) {
  if (!LAM_LAI && c.vai === 'noi_dau' && c.nguon === 'goc') { c.nguon = 'pexels'; c.tu_khoa = c.tu_khoa || 'tired person kitchen'; }
  if (c.nguon !== 'goc') continue;
  let d = dungDuoc.find((x) => x.id === c.doan && !daDungDoan.has(x.id)) || dungDuoc.find((x) => !daDungDoan.has(x.id));
  if (!d && customerImages.length) { c.nguon = 'anh'; c.anh = Number.isInteger(c.anh) ? c.anh : daDungDoan.size % customerImages.length; daDungDoan.add(-1 - daDungDoan.size); continue; }
  if (!d) { c.nguon = 'pexels'; c.tu_khoa = c.tu_khoa || 'clean drinking water glass'; continue; }
  daDungDoan.add(d.id); c.tu = d.tu; c.den = d.den; c.mo_ta = d.mo_ta; c.tep = d.tep;
}
// Làm lại: kiểm cứng ở trên có thể đổi cảnh thiếu đoạn gốc sang pexels — chặn lại tối đa 2, ưu tiên giữ cảnh chốt.
if (LAM_LAI) {
  const px = kb.canh.map((c, i) => (c.nguon === 'pexels' ? i : -1)).filter((i) => i >= 0);
  const cuoi = kb.canh.length - 1;
  const giu = new Set([...(px.includes(cuoi) ? [cuoi] : []), ...px.filter((i) => i !== cuoi)].slice(0, 2));
  const bo = px.filter((i) => !giu.has(i));
  if (bo.length) log(`Bỏ ${bo.length} cảnh ngoài vì làm lại chỉ được 2 cảnh minh hoạ`);
  kb.canh = kb.canh.filter((c, i) => !bo.includes(i));
}
// AI hay bỏ quên video thứ hai của khách: đổi một cảnh ảnh sản phẩm sang video chưa dùng.
for (const file of new Set(dungDuoc.filter((d) => d.tep).map((d) => d.tep))) {
  if (kb.canh.some((c) => c.tep === file)) continue;
  const c = kb.canh.find((x) => x.nguon === 'anh' && x.vai !== 'noi_dau') || kb.canh.filter((x) => x.nguon === 'goc' && kb.canh.filter((y) => y.tep === x.tep).length > 2)[0];
  const d = dungDuoc.find((x) => x.tep === file && !daDungDoan.has(x.id));
  if (!c || !d) continue;
  daDungDoan.add(d.id); Object.assign(c, { nguon: 'goc', tu: d.tu, den: d.den, mo_ta: d.mo_ta, tep: d.tep });
}
log('Phân tích:', kb.phan_tich);

// ---------- 4. Pexels có kiểm ảnh bìa ----------
const daDungClip = new Set();
const CHON_CLIP = `Chọn clip stock hợp nhất với cảnh cần. Loại clip có máy lọc nước/thiết bị/thương hiệu/logo rõ, có chữ trên hình, hoặc lạc ý. Trả {"chon":<số thứ tự hoặc -1>,"ly_do":"..."}`;
async function pickPexels(c) {
  for (const q of [c.tu_khoa, c.tu_khoa.split(' ').slice(0, 2).join(' ')]) {
    const p = new URLSearchParams({ query: q, orientation: 'portrait', per_page: '12', size: 'medium' });
    const ds = ((await callApi(`/v1/stock/pexels/videos/search?${p}`)).videos || [])
      .filter((v) => v.height > v.width && v.duration >= 4 && !daDungClip.has(v.id)).slice(0, 6);
    if (!ds.length) continue;
    const image = await Promise.all(ds.map(async (v, k) => { const f = `tam/bia-${v.id}.jpg`; await download(v.image, f).catch(() => null); return f; }));
    const nd = [{ type: 'text', text: `Cảnh cần: ${c.can_thay || c.loi}` }, ...ds.flatMap((v, k) => fs.existsSync(image[k]) ? [{ type: 'text', text: `#${k}` }, { type: 'image_url', image_url: { url: b64(image[k]) } }] : [])];
    const { chon } = await askAi(CHON_CLIP, nd);
    const v = ds[chon];
    // 4 cảnh chọn song song: cảnh khác có thể vừa lấy đúng clip này trong lúc chờ AI.
    if (!v || daDungClip.has(v.id)) continue;
    daDungClip.add(v.id);
    const f = v.video_files.filter((x) => x.height > x.width).sort((a, b) => Math.abs(a.height - 1280) - Math.abs(b.height - 1280))[0];
    return download(f.link, `public/tu-lieu/pexels-${v.id}.mp4`);
  }
  return null;
}

// ---------- 5. giọng + props ----------
async function giong(error, i, attempt = 0) {
  const j = await callApi('/v1/text-to-speech', { voice_id: Number(arg.giong || 9019), text: error, speed: Number(arg.toc_do || 1.1) });
  for (let k = 0; k < 200; k++) {
    await new Promise((x) => setTimeout(x, 1500));
    const t = await callApi(`/v1/text-to-speech/${j.job_id}`);
    if (t.status === 'failed') { if (attempt < 2) return giong(error, i, attempt + 1); throw new Error('Giọng đọc lỗi: ' + t.message); }
    if (t.status === 'completed') return download(t.result.audio_url, `public/tu-lieu/giong-${i}.mp3`);
  }
  throw new Error('Giọng đọc quá giờ');
}

const DOI_SONG = ['anh-ai', 'video-ai'].includes(arg['canh-doi-song']) ? arg['canh-doi-song'] : 'pexels';
let soVideoAI = 0;
log(`Lấy clip (${DOI_SONG}) + giọng đọc`);
const canh = [];
for (let n = 0; n < kb.canh.length; n += 4) {   // cổng giới hạn 8 lệnh chạy dở mỗi khoá
  canh.push(...await Promise.all(kb.canh.slice(n, n + 4).map(async (c, k) => {
    const i = n + k;
    let hinh = c.tep || (hasCustomerImages ? null : 'goc.mp4');
    // Khách chọn nguồn cảnh đời sống: pexels (mặc định) | anh-ai | video-ai. Video AI đắt nên tối đa 3 cảnh, còn lại ảnh AI.
    if (c.nguon === 'pexels' && DOI_SONG !== 'pexels') {
      const moTa = `${c.can_thay || c.loi}, Vietnamese person, photorealistic, vertical 9:16, no text, no logo, no brand`;
      try {
        if (DOI_SONG === 'video-ai' && soVideoAI++ < 3) hinh = taoAI('video', moTa, `public/tu-lieu/ai-${i}.mp4`).replace('public/', '');
        else { hinh = (await generateImage(moTa, `public/tu-lieu/ai-${i}.png`)).replace('public/', ''); c.nguon = 'anh'; c.hinhAI = hinh; }
        if (!fs.existsSync('public/' + hinh)) throw new Error('không ra tệp');
      } catch (e) { log(`Tạo ${DOI_SONG} cảnh ${i} lỗi, dùng Pexels:`, String(e.message).slice(0, 100)); c.nguon = 'pexels'; delete c.hinhAI; hinh = c.tep || (hasCustomerImages ? null : 'goc.mp4'); }
    }
    if (c.nguon === 'pexels') {
      const f = await pickPexels(c) || await pickPexels({ ...c, tu_khoa: c.tu_khoa.split(' ')[0] }) || await pickPexels({ ...c, tu_khoa: 'stressed woman hands' }) || await pickPexels({ ...c, tu_khoa: 'frustrated woman' });
      if (f) hinh = f.replace('public/', '');
      else if (arg.ai === '1' || !(customerImages.length && c.vai !== 'noi_dau') && !dungDuoc.some((x) => !daDungDoan.has(x.id))) {
        // Không còn nguồn nào chưa dùng: thà một ảnh AI còn hơn chiếu lại nguyên video gốc từ đầu.
        if (arg.ai !== '1') log(`Cảnh ${i}: Pexels không có clip hợp, tạo ảnh AI`); hinh = (await generateImage(`${c.can_thay || c.loi}, ${c.vai === 'noi_dau' ? '' : `product close-up only (${arg.nganh}), no people, no face, no hands holding phone, `}photorealistic, vertical 9:16, no text, no logo`, `public/tu-lieu/ai-${i}.png`)).replace('public/', ''); c.nguon = 'anh'; c.hinhAI = hinh; }
      // Lời nỗi đau đặt lên ảnh sản phẩm là tự bôi xấu sản phẩm — không bao giờ.
      else if (customerImages.length && c.vai !== 'noi_dau') { c.nguon = 'anh'; c.anh = i % customerImages.length; }
      else if (dungDuoc.some((x) => !daDungDoan.has(x.id))) { const d = dungDuoc.find((x) => !daDungDoan.has(x.id)); daDungDoan.add(d.id); Object.assign(c, { nguon: 'goc', tu: d.tu, den: d.den }); hinh = d.tep || 'goc.mp4'; }
    }
    // Cảnh goc thiếu tu/den sẽ chiếu nguyên video gốc từ đầu — gán đoạn chưa dùng, hết đoạn thì ảnh AI.
    if (c.nguon === 'goc' && c.tu == null) {
      const d = dungDuoc.find((x) => x.id === c.doan && !daDungDoan.has(x.id)) || dungDuoc.find((x) => !daDungDoan.has(x.id));
      if (d) { daDungDoan.add(d.id); Object.assign(c, { tu: d.tu, den: d.den }); hinh = d.tep || 'goc.mp4'; }
      else { c.nguon = 'anh'; c.hinhAI = (await generateImage(`${c.can_thay || c.loi}, ${c.vai === 'noi_dau' ? '' : `product close-up only (${arg.nganh}), no people, no face, no hands holding phone, `}photorealistic, vertical 9:16, no text, no logo`, `public/tu-lieu/ai-${i}.png`)).replace('public/', ''); }
    }
    if (c.nguon === 'anh' && !c.hinhAI && !customerImages.length) c.hinhAI = (await generateImage(`${c.can_thay || c.loi}, ${c.vai === 'noi_dau' ? '' : `product close-up only (${arg.nganh}), no people, no face, no hands holding phone, `}photorealistic, vertical 9:16, no text, no logo`, `public/tu-lieu/ai-${i}.png`)).replace('public/', '');
    if (c.nguon === 'anh') hinh = c.hinhAI || (customerImages[c.anh] || customerImages[0]).hinh;
    if (!hinh) { const d = dungDuoc[i % dungDuoc.length]; Object.assign(c, { nguon: 'goc', tu: d.tu, den: d.den }); hinh = d.tep; }
    const am = (await giong(c.loi, i)).replace('public/', '');
    return { loi: c.loi, nguon: c.nguon, tu: c.tu, den: c.den, hinh, am, giay: ffprobeGiay('public/' + am), mo: dungDuoc.find((d) => d.tep && d.tep === hinh)?.mo };
  })));
}
fs.writeFileSync('props.json', JSON.stringify({ canh }, null, 2));
fs.writeFileSync('tam/bao-cao.json', JSON.stringify({ phan_tich: kb.phan_tich, phan_loai: classify, doan: dungDuoc, canh }, null, 2));
log(canh.map((c, i) => `${i}. ${c.giay.toFixed(1)}s ${c.nguon}${c.nguon === 'goc' ? ` ${c.tu.toFixed(1)}-${c.den.toFixed(1)}` : ''} ${c.hinh} | ${c.loi}`).join('\n'));

// ---------- 6. render ----------
const ra = arg.ra || '../video-reup.mp4';
const trinhDuyet = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find((f) => fs.existsSync(f));
log('Render', ra);
execFileSync(process.execPath, [REMOTION, 'render', 'src/index.ts', 'Reup', ra, '--props=props.json', '--concurrency=4', ...(trinhDuyet ? [`--browser-executable=${trinhDuyet}`] : [])], { stdio: ['ignore', 'ignore', 'inherit'] });
// Remotion ghép từ ảnh JPEG nên ra dải màu yuvj420p — QuickTime, Safari, nhiều điện thoại không mở được. Ép về yuv420p chuẩn.
{ const tam = ra.replace(/\.mp4$/, '') + '.chuan.mp4';
  ffmpeg('-i', ra, '-vf', 'scale=out_range=tv:out_color_matrix=bt709,format=yuv420p', '-c:v', 'libx264', '-profile:v', 'high', '-crf', '20', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tam);
  fs.renameSync(tam, ra); }
log(`Xong ${ra}: ${ffprobeGiay(ra).toFixed(1)}s`);
