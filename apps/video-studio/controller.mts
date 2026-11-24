import { All, Controller, Get, Post } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { api } from './http.mjs';
import { findVideos, isXiaohongshuLink, report, PLATFORMS, usesDirectResearch, xiaohongshuVideoUrl } from './trend-research.mjs';
import { Dung, type DungContext } from './app.mjs';
import { APP_DIR, OUTPUT_DIR, PRODUCTS_DIR, UPLOAD_EXTENSIONS, jobs, queue, processes, runNext, readSchedule, writeSchedule, machineKey,
  formatDate, runSchedule, CHO_LICH, checkSchedule, publicSchedule, respond, sendUiFile, state } from './service.mjs';

/** Each method keeps the route body of the old single request handler; Nest picks the method by path. */
@Controller()
export class VideoController {
  // The page and its two assets are built from ui/ (npm run build:web).
  @Get(["/", "index.html"])
  @Dung()
  async root(ctx: DungContext) {
    return await sendUiFile(ctx.res, path.join(APP_DIR, "web", "studio.html"), { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "SAMEORIGIN", "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; media-src 'self' https: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'" });
  }

  @Get(["studio.js", "studio.css"])
  @Dung()
  async asset(ctx: DungContext) {
    const { res, u } = ctx;
    return await sendUiFile(res, path.join(APP_DIR, "web", u.pathname.slice(1)), {
      "Content-Type": u.pathname.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/css; charset=utf-8",
      "Cache-Control": "no-store",
    });
  }

  @Get("voices")
  @Dung()
  async voices(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (req.method === 'GET' && u.pathname === '/voices') {
      try { state.voiceCache ||= await api.get('https://revidapi.com/v1/voice-library', { timeout: 20000 }).then((r) => (r.data.voices || []).map((v) => ({ id: v.id, ten: v.name, gioi: v.gender, vung: v.region }))); return respond(res, 200, state.voiceCache, cors); }
      catch { state.voiceCache = null; return respond(res, 502, { loi: 'Không lấy được danh sách giọng' }, cors); }
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Post("preview")
  @Dung()
  async downloadSource(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (req.method === 'POST' && u.pathname === '/preview') {
      const apiKey = String(req.headers['x-api-key'] || ''); if (!apiKey) return respond(res, 401, { loi: 'Thiếu khoá: chạy lại lệnh cài' }, cors);
      let body = ''; for await (const c of req) { body += c; if (body.length > 4096) return respond(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
      let link = ''; try { link = String(JSON.parse(body || '{}').url || ''); } catch { /* báo lỗi bên dưới */ }
      if (!/^https?:\/\//.test(link)) return respond(res, 400, { loi: 'Link không hợp lệ' }, cors);
      const isXiaohongshu = isXiaohongshuLink(link);
      if (isXiaohongshu && !fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để tải video Xiaohongshu' }, cors);
      try {
        const callApi = async (route, t) => { const r = await api.post('https://revidapi.com' + route, t, { headers: { 'x-api-key': apiKey }, timeout: 120000 }); const j = r.data && typeof r.data === 'object' ? r.data : {}; if (r.status >= 400) throw new Error(j?.error?.message || j?.detail || `lỗi ${r.status}`); return j; };
        let v = '';
        if (isXiaohongshu) v = await xiaohongshuVideoUrl(link);
        else if (/douyin\.com|iesdouyin/.test(link)) v = (await callApi('/v1/douyin/download', { url: link })).video_url;
        else if (/tiktok\.com/.test(link)) {
          v = await callApi('/v1/tiktok/download', { url: link }).then((j) => j.video_url).catch(async (e) => {
            const id = /\/video\/(\d+)/.exec(link)?.[1]; if (!id) throw e;
            const d = (await callApi('/v1/tiktok/video', { aweme_id: id }))?.data?.aweme_detail?.video || {};
            return [d.play_addr_h264, d.play_addr, d.download_addr].map((x) => x?.url_list?.[0]).find(Boolean) || Promise.reject(e);
          });
        } else v = (await callApi('/v1/download', { url: link })).video_url;
        const r = await api.get(v, { responseType: 'arraybuffer', ...(isXiaohongshu ? { maxRedirects: 0 } : {}), ...(/douyinvod|douyincdn/.test(v) ? { headers: { Referer: 'https://www.douyin.com/', 'User-Agent': 'Mozilla/5.0 Chrome/124' } } : {}) });
        if (r.status >= 300) throw new Error(`tải video lỗi ${r.status}`);
        const name = randomBytes(8).toString('hex') + '.mp4', dir = path.join(APP_DIR, 'preview');
        fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), Buffer.from(r.data));
        return respond(res, 200, { ten: name }, cors);
      } catch (e) { return respond(res, 502, { loi: `Không tải được video: ${String(e.message).slice(0, 160)}` }, cors); }
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Get("preview/:name")
  @Dung()
  previewVideo(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (req.method === 'GET' && /^\/preview\/[0-9a-f]{16}\.mp4$/.test(u.pathname)) {
      const f = path.join(APP_DIR, 'preview', path.basename(u.pathname));
      if (!fs.existsSync(f)) return respond(res, 404, { loi: 'Không còn video' }, cors);
      res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': fs.statSync(f).size, ...cors }); return fs.createReadStream(f).pipe(res);
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @All("machine")
  @Dung()
  machine(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (u.pathname === '/machine') return respond(res, 200, { coKhoa: !!(fromOwnPage && machineKey()), nghienCuuTrucTiep: fromOwnPage && usesDirectResearch(), thuMuc: OUTPUT_DIR }, cors);
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Post("search")
  @Dung()
  async search(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (req.method === 'POST' && u.pathname === '/search') {
      const direct = usesDirectResearch();
      const apiKey = String(req.headers['x-api-key'] || '');
      if (direct && !fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để dùng khoá nghiên cứu đã cấu hình' }, cors);
      if (!direct && !apiKey) return respond(res, 401, { loi: 'Thiếu khoá: chạy lại lệnh cài' }, cors);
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
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Get("results")
  @Dung()
  results(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (req.method === 'GET' && u.pathname === '/results') {
      const videoFiles = fs.readdirSync(OUTPUT_DIR).filter((f) => /^[0-9a-f]{32}\.mp4$/.test(f)).map((f) => ({ tep: `/files/${f}`, luc: fs.statSync(path.join(OUTPUT_DIR, f)).mtimeMs })).sort((a, b) => b.luc - a.luc).slice(0, 30);
      return respond(res, 200, { ds: videoFiles, viec: [...jobs].filter(([, v]) => v.trangThai !== 'xong').map(([id, v]) => ({ id, trangThai: v.trangThai, cuoi: v.nhatKy.at(-1) || '' })) }, cors);
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @All("health")
  @Dung()
  health(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (u.pathname === '/health') return respond(res, 200, { ok: true, dangChay: state.isRunning, hang: queue.length }, cors);
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Post("products/:code/:file")
  @Dung()
  async uploadProductFile(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    const productMatch = /^\/products\/([0-9a-f]{32})\/([^/]{1,120})$/.exec(u.pathname);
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
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Post("build")
  @Dung()
  async build(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (req.method === 'POST' && u.pathname === '/build') {
      let body = ''; for await (const c of req) { body += c; if (body.length > 65536) return respond(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
      let t; try { t = JSON.parse(body || '{}'); } catch { return respond(res, 400, { loi: 'JSON hỏng' }, cors); }
      const apiKey = String(req.headers['x-api-key'] || '');
      if (!apiKey || !t.url || !['dich', 'viet-lai', 'tao-moi', 'tu-dong'].includes(t.cheDo)) return respond(res, 400, { loi: 'Thiếu khoá, link hoặc chế độ' }, cors);
      // Link phải là http(s): chuỗi bắt đầu bằng "--" sẽ bị đọc thành tham số của make-video.mjs.
      if (!/^https?:\/\/[^\s]+$/i.test(String(t.url))) return respond(res, 400, { loi: 'Link không hợp lệ' }, cors);
      if (isXiaohongshuLink(String(t.url)) && !fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để dựng video Xiaohongshu' }, cors);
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
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @All(["schedule", "schedule/run-now"])
  @Dung()
  async schedule(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (u.pathname === '/schedule' || u.pathname === '/schedule/run-now') {
      if (usesDirectResearch() && !fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để dùng khoá nghiên cứu đã cấu hình' }, cors);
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
      if (u.pathname === '/schedule/run-now') { if (!l.tuKhoa) return respond(res, 400, { loi: 'Thiếu từ khoá' }, cors); if (state.isScheduleRunning) return respond(res, 409, { loi: 'Lịch đang chạy' }, cors); void runSchedule(l, null); }
      return respond(res, 200, publicSchedule(readSchedule()), cors);
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Post("jobs/:id/stop")
  @Dung()
  stopJob(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    const stopMatch = req.method === 'POST' && /^\/jobs\/([0-9a-f]{32})\/stop$/.exec(u.pathname);
    if (stopMatch) {
      const v = jobs.get(stopMatch[1]); if (!v) return respond(res, 404, { loi: 'Không có việc này' }, cors);
      const i = queue.findIndex((h) => h.id === stopMatch[1]); if (i >= 0) queue.splice(i, 1);
      if (v.trangThai === 'cho' || v.trangThai === 'dang-chay') { v.trangThai = 'da-dung'; v.loi = 'Đã dừng'; const tt = processes.get(stopMatch[1]); if (tt) try { process.kill(-tt.pid, 'SIGTERM'); } catch { tt.kill('SIGTERM'); } }
      return respond(res, 200, v, cors);
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @All("jobs/:id")
  @Dung()
  job(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    const m = /^\/jobs\/([0-9a-f]{32})$/.exec(u.pathname);
    if (m) return jobs.has(m[1]) ? respond(res, 200, jobs.get(m[1]), cors) : respond(res, 404, { loi: 'Không có việc này' }, cors);
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @All("files/:name")
  @Dung()
  videoFile(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    const f = /^\/files\/([0-9a-f]{32}\.mp4)$/.exec(u.pathname);
    if (f && fs.existsSync(path.join(OUTPUT_DIR, f[1]))) {
      const p = path.join(OUTPUT_DIR, f[1]); const n = fs.statSync(p).size;
      const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      if (r) { const a = +r[1], b = Math.min(r[2] ? +r[2] : n - 1, n - 1); if (a > b) { res.writeHead(416, { ...cors, 'Content-Range': `bytes */${n}` }); return res.end(); } res.writeHead(206, { ...cors, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': b - a + 1 }); return fs.createReadStream(p, { start: a, end: b }).pipe(res); }
      res.writeHead(200, { ...cors, 'Content-Type': 'video/mp4', 'Content-Length': n, 'Accept-Ranges': 'bytes' }); return fs.createReadStream(p).pipe(res);
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @All("{*path}")
  @Dung()
  notFound(ctx: DungContext) { return respond(ctx.res, 404, { loi: 'Không có' }, ctx.cors); }
}
