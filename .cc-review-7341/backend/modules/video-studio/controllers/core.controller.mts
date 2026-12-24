import { All, Controller, Get, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { getWebChatStatus, getWebMediaStatus, getWebVideoStatus, researchMarket } from '../trend-research.mjs';
import { Dung, type DungContext, ErrorsFilter } from '../gateway.mjs';
import { OUTPUT_DIR, jobs, queue, processes, checkSearchQuery, respond, state, capabilities } from '../service.mjs';

/** Video Studio — Trạng thái, tìm kiếm, kết quả và tệp video. */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoCoreController {
  @All("machine")
  @Dung()
  machine(ctx: DungContext) {
    const { res, cors, u } = ctx;
    if (u.pathname === '/machine') {
      return respond(res, 200, {
        aiTrinhDuyet: getWebChatStatus(),
        aiAnhTrinhDuyet: getWebMediaStatus(),
        aiVideoTrinhDuyet: getWebVideoStatus(),
        thuMuc: OUTPUT_DIR,
        khaNang: capabilities(),
      }, cors);
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Post("search")
  @Dung()
  async search(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (req.method === 'POST' && u.pathname === '/search') {
      if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để dùng AI trình duyệt đã cấu hình' }, cors);
      const webChat = getWebChatStatus();
      if (!webChat.ready) return respond(res, 400, { loi: webChat.problem || 'Chưa cấu hình AI trình duyệt ở Cài đặt' }, cors);
      let body = ''; for await (const c of req) { body += c; if (body.length > 32768) return respond(res, 413, { loi: 'Yêu cầu quá lớn' }, cors); }
      let t; try { t = JSON.parse(body || '{}'); } catch { return respond(res, 400, { loi: 'JSON hỏng' }, cors); }
      if (typeof t.tuKhoa !== 'string' || !t.tuKhoa.trim() || t.tuKhoa.length > 200) return respond(res, 400, { loi: 'Nhập từ khoá' }, cors);
      const q = { tuKhoa: t.tuKhoa.trim(), huong: t.huong, khung: t.khung, doDai: t.doDai, khuVuc: t.khuVuc, doiThu: t.doiThu, thuongHieu: t.thuongHieu, taiLieu: t.taiLieu, nen: t.nen };
      const error = checkSearchQuery(q); if (error) return respond(res, 400, { loi: error }, cors);
      try {
        const { tong, ds, noi, truyVan: query, loi: loiNen, baoCao, nhaCungCap } = await researchMarket(q);
        return respond(res, 200, { tong, ds: ds.slice(0, 30), noi, truyVan: query, loiNen, baoCao, nhaCungCap }, cors);
      } catch (e) {
        return respond(res, 502, { loi: e instanceof Error ? e.message : 'Nghiên cứu lỗi' }, cors);
      }
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Get("results")
  @Dung()
  results(ctx: DungContext) {
    const { req, res, cors, u } = ctx;
    if (req.method === 'GET' && u.pathname === '/results') {
      const videoFiles = fs.readdirSync(OUTPUT_DIR).filter((f) => /^[0-9a-f]{32}\.mp4$/.test(f)).map((f) => ({ tep: `/files/${f}`, luc: fs.statSync(path.join(OUTPUT_DIR, f)).mtimeMs })).sort((a, b) => b.luc - a.luc).slice(0, 30);
      const viec = [...jobs].reverse().slice(0, 20).map(([id, v]) => ({
        id,
        trangThai: v.trangThai,
        cheDo: v.cheDo || '',
        cuoi: v.nhatKy.at(-1) || '',
        loi: v.loi || '',
        tep: v.tep || '',
        moTa: v.moTa || '',
      }));
      return respond(res, 200, { ds: videoFiles, viec }, cors);
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @All("health")
  @Dung()
  health(ctx: DungContext) {
    const { res, cors, u } = ctx;
    if (u.pathname === '/health') return respond(res, 200, { ok: true, dangChay: state.isRunning, hang: queue.length }, cors);
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @Post("jobs/:id/stop")
  @Dung()
  stopJob(ctx: DungContext) {
    const { req, res, cors, u } = ctx;
    const stopMatch = req.method === 'POST' && /^\/jobs\/([0-9a-f]{32})\/stop$/.exec(u.pathname);
    if (stopMatch) {
      const v = jobs.get(stopMatch[1]); if (!v) return respond(res, 404, { loi: 'Không có việc này' }, cors);
      const i = queue.findIndex((h) => h.id === stopMatch[1]); if (i >= 0) queue.splice(i, 1);
      if (v.trangThai === 'cho' || v.trangThai === 'dang-chay') {
        v.trangThai = 'da-dung';
        v.loi = 'Đã dừng';
        const tt = processes.get(stopMatch[1]);
        if (tt) try { process.kill(-tt.pid, 'SIGTERM'); } catch { tt.kill('SIGTERM'); }
      }
      return respond(res, 200, v, cors);
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @All("jobs/:id")
  @Dung()
  job(ctx: DungContext) {
    const { res, cors, u } = ctx;
    const m = /^\/jobs\/([0-9a-f]{32})$/.exec(u.pathname);
    if (m) return jobs.has(m[1]) ? respond(res, 200, jobs.get(m[1]), cors) : respond(res, 404, { loi: 'Không có việc này' }, cors);
    return respond(res, 404, { loi: 'Không có' }, cors);
  }

  @All("files/:name")
  @Dung()
  videoFile(ctx: DungContext) {
    const { req, res, cors, u } = ctx;
    const f = /^\/files\/([0-9a-f]{32}\.mp4)$/.exec(u.pathname);
    if (f && fs.existsSync(path.join(OUTPUT_DIR, f[1]))) {
      const p = path.join(OUTPUT_DIR, f[1]); const n = fs.statSync(p).size;
      const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
      if (r) { const a = +r[1], b = Math.min(r[2] ? +r[2] : n - 1, n - 1); if (a > b) { res.writeHead(416, { ...cors, 'Content-Range': `bytes */${n}` }); return res.end(); } res.writeHead(206, { ...cors, 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${n}`, 'Content-Length': b - a + 1 }); return fs.createReadStream(p, { start: a, end: b }).pipe(res); }
      res.writeHead(200, { ...cors, 'Content-Type': 'video/mp4', 'Content-Length': n, 'Accept-Ranges': 'bytes' }); return fs.createReadStream(p).pipe(res);
    }
    return respond(res, 404, { loi: 'Không có' }, cors);
  }
}
