import { All, Controller, Get, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { buildVideoGenerationPrompt, withVideoDirectorSystemPrompt } from '../../infrastructure/video-prompt.js';
import { getWebChatStatus, getWebMediaStatus, getWebVideoStatus, makeWebChatMedia, researchMarket } from './trend-research.mjs';
import { Dung, ErrorsFilter, type DungContext } from './gateway.mjs';
import {
  OUTPUT_DIR, PRODUCTS_DIR, jobs, queue, processes, runNext,
  checkSearchQuery, respond, state, capabilities, callAiJson, sliceGrid, scriptSchema, scenesSchema,
} from './service.mjs';
import { assertProductUrl, downloadProductImages, fetchProductInfo, type ProductInfo } from './product-url.mjs';
import { ALL_ANGLES, ANGLES, angleSystemPrompt, angleUserPrompt, anglesSchema, type Angle } from './angles.mjs';
import { clampVariantCount, hooksSchema, withHook, type SpecSceneInput } from './hook-variants.mjs';

type GridSize = 3 | 4 | 5;
const gridLabelOf = (n: GridSize) => `${n}×${n}`;
const gridCodeOf = (n: GridSize) => `${n}x${n}`;

function productStoryboardSpec(duration: number): {
  gridSize: GridSize;
  sheetCount: 1 | 2;
  scenesPerSheet: 9 | 16 | 25;
  expectedScenes: 9 | 16 | 25 | 32;
  gridLabel: string;
  gridCode: string;
} {
  const gridSize: GridSize = duration <= 15 ? 3 : duration === 60 ? 5 : 4;
  const sheetCount: 1 | 2 = 1;
  const scenesPerSheet = (gridSize * gridSize) as 9 | 16 | 25;
  const expectedScenes = (sheetCount * scenesPerSheet) as 9 | 16 | 25 | 32;
  return {
    gridSize,
    sheetCount,
    scenesPerSheet,
    expectedScenes,
    gridLabel: gridLabelOf(gridSize),
    gridCode: gridCodeOf(gridSize),
  };
}

function resolveGridSize(t: Record<string, any>, scenesLen = 0): GridSize {
  const explicit = Number(t.gridSize);
  if (explicit === 3 || explicit === 4 || explicit === 5) return explicit;
  const dur = Number(t.targetDuration);
  if (dur === 10 || dur === 15) return 3;
  if (dur === 60) return 5;
  if (dur === 30) return 4;
  if (scenesLen > 0 && scenesLen <= 9) return 3;
  return 4;
}

const ASSET_CONTENT_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
};

async function readJsonBody(req: any, limit = 65536) {
  let body = '';
  for await (const c of req) {
    body += c;
    if (body.length > limit) throw Object.assign(new Error('Yêu cầu quá lớn'), { status: 413 });
  }
  try { return JSON.parse(body || '{}'); }
  catch { throw Object.assign(new Error('JSON hỏng'), { status: 400 }); }
}

function buildRenderSpec(t: Record<string, any>, projectId: string) {
  const createType = ['product', 'long', 'standard'].includes(String(t.createType)) ? String(t.createType) : 'standard';
  const format = ['9:16', '1:1', '16:9'].includes(t.format) ? t.format : '9:16';
  const transitionStyle = ['auto', 'fade', 'slide', 'wipe', 'none'].includes(String(t.transitionStyle)) ? String(t.transitionStyle) : 'auto';
  if (!Array.isArray(t.scenes) || !t.scenes.length || t.scenes.length > 64) {
    throw Object.assign(new Error('Storyboard cần từ 1 đến 64 cảnh'), { status: 400 });
  }
  const dir = path.join(PRODUCTS_DIR, projectId);
  fs.mkdirSync(dir, { recursive: true });
  const resolveAsset = (fileName?: string) => {
    if (!fileName || typeof fileName !== 'string') return undefined;
    const safe = path.basename(fileName);
    const full = path.join(dir, safe);
    return fs.existsSync(full) ? full : undefined;
  };
  const scenes = t.scenes.map((s: any, idx: number) => ({
    id: String(s?.id || `scene-${idx}`),
    duration: Math.max(0.4, Math.min(30, Number(s?.duration) || 3)),
    narration: String(s?.narration || '').slice(0, 600),
    mediaType: s?.mediaType === 'video' ? 'video' : s?.mediaType === 'image' ? 'image' : 'none',
    mediaFile: resolveAsset(s?.mediaFileName),
    fitClip: s?.fitClip === true,
  }));
  const hookText = typeof t.hookText === 'string' && t.hookText.trim() ? t.hookText.trim().slice(0, 40) : undefined;
  return {
    dir,
    spec: {
      projectId,
      createType,
      format,
      transitionStyle,
      pauseSeconds: createType === 'product' || createType === 'long' ? 0 : 0.25,
      language: String(t.language || 'vi'),
      musicVolume: Math.min(1, Math.max(0, Number(t.musicVolume) || 0.25)),
      includeSubtitles: t.includeSubtitles !== false,
      voiceover: t.voiceover === true,
      logoFile: resolveAsset(t.logoFileName),
      musicFile: resolveAsset(t.musicFileName),
      ...(hookText ? { hookText } : {}),
      scenes,
    },
  };
}

/** Video Studio HTTP controller — thuần cục bộ + Browser AI (không dùng RevidAPI). */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoController {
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

  @Post("create/assets/:projectId/:file")
  @Dung()
  async uploadCreateAsset(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    const match = /^\/create\/assets\/([0-9a-f]{32})\/([^/]{1,120})$/.exec(u.pathname);
    if (!match) return respond(res, 404, { loi: 'Không có' }, cors);
    if (!fromOwnPage) return respond(res, 403, { loi: 'Chỉ cho phép tải tư liệu từ giao diện Video Studio trên máy' }, cors);
    const projectId = match[1];
    const cleanName = decodeURIComponent(match[2]).replace(/[^\p{L}\p{N}._ -]/gu, '_');
    const ext = path.extname(cleanName).toLowerCase();
    if (cleanName.startsWith('.') || !Object.hasOwn(ASSET_CONTENT_TYPES, ext)) {
      return respond(res, 400, { loi: 'Chỉ nhận ảnh (JPG, PNG, WEBP), video (MP4, MOV, WEBM) hoặc nhạc nền (MP3, M4A)' }, cors);
    }
    const dir = path.join(PRODUCTS_DIR, projectId);
    fs.mkdirSync(dir, { recursive: true });
    if (fs.readdirSync(dir).length >= 240) return respond(res, 413, { loi: 'Tối đa 240 tư liệu mỗi bản nháp' }, cors);
    const storedName = `${randomBytes(6).toString('hex')}-${cleanName}`;
    const tmpFile = path.join(dir, `.${randomBytes(6).toString('hex')}`);
    const w = fs.createWriteStream(tmpFile);
    let n = 0;
    for await (const c of req) {
      n += c.length;
      if (n > 150 * 1024 * 1024) {
        w.destroy(); fs.rmSync(tmpFile, { force: true });
        return respond(res, 413, { loi: 'Tệp quá 150MB' }, cors);
      }
      w.write(c);
    }
    await new Promise((done) => w.end(done));
    fs.renameSync(tmpFile, path.join(dir, storedName));
    const kind = /^\.(mp4|mov|m4v|webm)$/i.test(ext) ? 'video' : /^\.(mp3|m4a)$/i.test(ext) ? 'audio' : 'image';
    return respond(res, 200, {
      ok: true,
      ten: cleanName,
      fileName: storedName,
      kind,
      url: `/create/assets/${projectId}/${encodeURIComponent(storedName)}`,
    }, cors);
  }

  @Get("create/assets/:projectId/:file")
  @Dung()
  getCreateAsset(ctx: DungContext) {
    const { req, res, cors, u } = ctx;
    const match = /^\/create\/assets\/([0-9a-f]{32})\/([^/]{1,180})$/.exec(u.pathname);
    if (!match) return respond(res, 404, { loi: 'Không có' }, cors);
    const fileName = path.basename(decodeURIComponent(match[2]));
    const full = path.join(PRODUCTS_DIR, match[1], fileName);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return respond(res, 404, { loi: 'Không thấy tư liệu' }, cors);
    const contentType = ASSET_CONTENT_TYPES[path.extname(fileName).toLowerCase()] || 'application/octet-stream';
    const size = fs.statSync(full).size;
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (range) {
      const a = +range[1], b = Math.min(range[2] ? +range[2] : size - 1, size - 1);
      if (a > b) { res.writeHead(416, { ...cors, 'Content-Range': `bytes */${size}` }); return res.end(); }
      res.writeHead(206, { ...cors, 'Content-Type': contentType, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 });
      return fs.createReadStream(full, { start: a, end: b }).pipe(res);
    }
    res.writeHead(200, { ...cors, 'Content-Type': contentType, 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' });
    return fs.createReadStream(full).pipe(res);
  }

  @Post("create/from-url")
  @Dung()
  async createFromUrl(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để đọc link sản phẩm' }, cors);
    try {
      const t = await readJsonBody(req, 16384);
      const rawUrl = String(t.url || '').trim();
      assertProductUrl(rawUrl);
      const product = await fetchProductInfo(rawUrl);
      const projectId = randomBytes(16).toString('hex');
      const dir = path.join(PRODUCTS_DIR, projectId);
      fs.mkdirSync(dir, { recursive: true });
      const referenceFileNames = await downloadProductImages(product.images, dir);
      return respond(res, 200, { projectId, product, referenceFileNames }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { loi: e instanceof Error ? e.message : 'Không đọc được trang sản phẩm, hãy tải ảnh lên tay' }, cors);
    }
  }

  @Post("create/script-angles")
  @Dung()
  async createScriptAngles(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để tạo kịch bản theo góc' }, cors);
    try {
      const t = await readJsonBody(req, 65536);
      const rawProduct = t.product && typeof t.product === 'object' ? t.product : null;
      const title = String(rawProduct?.title || '').trim();
      if (!title) return respond(res, 400, { loi: 'Thiếu thông tin sản phẩm' }, cors);
      const product: ProductInfo = {
        url: String(rawProduct.url || ''),
        title,
        price: typeof rawProduct.price === 'number' && Number.isFinite(rawProduct.price) ? rawProduct.price : null,
        currency: String(rawProduct.currency || 'VND'),
        description: String(rawProduct.description || ''),
        images: Array.isArray(rawProduct.images) ? rawProduct.images.filter((x: unknown) => typeof x === 'string') : [],
        rating: typeof rawProduct.rating === 'number' && Number.isFinite(rawProduct.rating) ? rawProduct.rating : null,
        reviewCount: typeof rawProduct.reviewCount === 'number' && Number.isFinite(rawProduct.reviewCount) ? rawProduct.reviewCount : null,
      };
      const requestedAngles = Array.isArray(t.angles)
        ? t.angles.filter((a: unknown): a is Angle => typeof a === 'string' && Object.hasOwn(ANGLES, a))
        : [];
      const angles: Angle[] = requestedAngles.length ? requestedAngles : ALL_ANGLES;
      const productDurations = [10, 15, 30, 60];
      const duration = productDurations.includes(Number(t.targetDuration)) ? Number(t.targetDuration) : 30;
      const projectId = /^[0-9a-f]{32}$/.test(String(t.projectId || '')) ? String(t.projectId) : '';
      const dir = projectId ? path.join(PRODUCTS_DIR, projectId) : '';
      let refImages: string[] = [];
      if (dir && fs.existsSync(dir)) {
        const names = Array.isArray(t.referenceFileNames) && t.referenceFileNames.length
          ? t.referenceFileNames.filter((f: unknown): f is string => typeof f === 'string' && !!f)
          : fs.readdirSync(dir).sort();
        refImages = names
          .map((f: string) => path.join(dir, path.basename(f)))
          .filter((p: string) => fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p))
          .slice(0, 4);
      }
      const parsed = await callAiJson(angleSystemPrompt(), angleUserPrompt(product, angles, duration), refImages, anglesSchema);
      const scripts = (parsed.scripts as { angle: Angle; hook: string; body: string; cta: string }[]).map((s) => ({
        angle: s.angle,
        hook: String(s.hook || '').trim(),
        body: String(s.body || '').trim(),
        cta: String(s.cta || '').trim(),
      }));
      return respond(res, 200, { scripts }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { loi: e instanceof Error ? e.message : 'Không tạo được kịch bản theo góc' }, cors);
    }
  }

  @Post("create/script")
  @Dung()
  async createScript(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để tạo kịch bản' }, cors);
    try {
      const t = await readJsonBody(req, 65536);
      const createType = ['product', 'long', 'standard'].includes(String(t.createType)) ? String(t.createType) : 'standard';
      const topic = String(t.topic || '').trim();
      if (!topic && !String(t.existingScript || '').trim()) {
        return respond(res, 400, { loi: 'Nhập chủ đề hoặc kịch bản có sẵn trước' }, cors);
      }
      const projectId = /^[0-9a-f]{32}$/.test(String(t.projectId || '')) ? String(t.projectId) : '';
      const dir = projectId ? path.join(PRODUCTS_DIR, projectId) : '';
      const refImages = (Array.isArray(t.referenceFileNames) ? t.referenceFileNames : [])
        .filter((f: unknown) => typeof f === 'string' && f)
        .map((f: string) => (dir ? path.join(dir, path.basename(f)) : ''))
        .filter((p: string) => p && fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p));

      if (createType === 'product' && !refImages.length) {
        return respond(res, 400, { loi: 'Video tạo sản phẩm bắt buộc phải có ít nhất 1 ảnh mẫu sản phẩm' }, cors);
      }

      const productDurations = [10, 15, 30, 60];
      const duration = createType === 'product'
        ? (productDurations.includes(Number(t.targetDuration)) ? Number(t.targetDuration) : 30)
        : createType === 'long'
          ? Math.min(600, Math.max(30, Number(t.targetDuration) || 90))
          : Math.min(180, Math.max(10, Number(t.targetDuration) || 35));
      const lang = String(t.language || 'vi');
      const systemPrompt = createType === 'product'
        ? 'Bạn là biên kịch video quảng cáo sản phẩm chuyên nghiệp cho doanh nghiệp Việt Nam. '
          + 'Quan sát kỹ ảnh mẫu sản phẩm được gửi kèm để mô tả đúng đặc điểm sản phẩm (không bịa sai màu sắc/kiểu dáng). '
          + 'Trả về DUY NHẤT JSON dạng {"hook":"1 câu mở thu hút","body":"nội dung chính ngắn gọn đúng nhịp thời lượng, mỗi ý xuống dòng","cta":"1 câu kêu gọi hành động rõ ràng"}. '
          + 'Viết tự nhiên để đọc thành tiếng, không chèn ký hiệu markdown hay emoji dư thừa.'
        : createType === 'long'
          ? 'Bạn là biên kịch video dài (storytelling / giải thích / bán hàng chuyên sâu) cho doanh nghiệp Việt Nam. '
            + 'Trả về DUY NHẤT JSON dạng {"hook":"đoạn mở đầu hấp dẫn 5-10 giây đầu","body":"nội dung triển khai theo từng phân đoạn rõ ràng, mỗi phân đoạn 1-2 câu xuống dòng để dễ chia thành các scene 5-10 giây","cta":"lời kết và kêu gọi hành động rõ ràng"}. '
            + 'Viết tự nhiên để đọc thành tiếng, không chèn ký hiệu markdown hay emoji dư thừa.'
          : 'Bạn là biên kịch video ngắn cho doanh nghiệp Việt Nam. Trả về DUY NHẤT JSON dạng '
            + '{"hook":"1-2 câu mở thu hút trong 3 giây đầu","body":"nội dung chính ngắn gọn, mỗi ý xuống dòng","cta":"1 câu kêu gọi hành động rõ ràng"}. '
            + 'Viết tự nhiên để đọc thành tiếng, không chèn ký hiệu markdown hay emoji dư thừa.';
      const sb = createType === 'product' ? productStoryboardSpec(duration) : null;
      const userPrompt = [
        `Chủ đề / sản phẩm: ${topic || '(theo kịch bản gốc)'}`,
        sb
          ? `Loại video: Video sản phẩm từ ảnh mẫu · Thời lượng chính xác: ${duration} giây (${sb.sheetCount === 2 ? `2 storyboard ${sb.gridLabel} = ${sb.expectedScenes} cảnh` : `1 storyboard ${sb.gridLabel} = ${sb.expectedScenes} cảnh`}). Độ dài lời thoại phải vừa khít ${duration} giây.`
          : createType === 'long'
            ? `Loại video: Video dài · Tổng thời lượng mục tiêu: ~${duration} giây · Mỗi scene kéo dài ${Math.max(5, Math.min(10, Number(t.sceneDuration) || 6))} giây.`
            : '',
        t.targetAudience ? `Khách hàng mục tiêu: ${String(t.targetAudience).slice(0, 600)}` : '',
        t.painPoints ? `Vấn đề khách hay nhắc: ${String(t.painPoints).slice(0, 1000)}` : '',
        t.contentAngle ? `Góc nội dung gợi ý: ${String(t.contentAngle).slice(0, 1200)}` : '',
        t.existingScript ? `Kịch bản có sẵn cần biên tập lại:\n${String(t.existingScript).slice(0, 6000)}` : '',
        `Định dạng: ${t.format || '9:16'} · Thời lượng mục tiêu: khoảng ${duration} giây · Ngôn ngữ: ${lang === 'en' ? 'Tiếng Anh' : 'Tiếng Việt'}`,
      ].filter(Boolean).join('\n');
      const parsed = await callAiJson(systemPrompt, userPrompt, refImages, scriptSchema);
      return respond(res, 200, {
        hook: String(parsed.hook || '').trim(),
        body: String(parsed.body || '').trim(),
        cta: String(parsed.cta || '').trim(),
      }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { loi: e instanceof Error ? e.message : 'Không tạo được kịch bản' }, cors);
    }
  }

  @Post("create/storyboard")
  @Dung()
  async createStoryboard(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để tạo storyboard' }, cors);
    try {
      const t = await readJsonBody(req, 131072);
      const createType = ['product', 'long', 'standard'].includes(String(t.createType)) ? String(t.createType) : 'standard';
      const hook = String(t.hook || '').trim();
      const body = String(t.body || '').trim();
      const cta = String(t.cta || '').trim();
      const topic = String(t.topic || '').trim();
      const targetAudience = String(t.targetAudience || '').trim();
      const painPoints = String(t.painPoints || '').trim();
      const contentAngle = String(t.contentAngle || '').trim();
      if (!hook && !body && !cta && !topic && !painPoints && !contentAngle) {
        return respond(res, 400, { loi: 'Nhập kịch bản hoặc chủ đề trước khi tạo storyboard' }, cors);
      }

      const projectId = /^[0-9a-f]{32}$/.test(String(t.projectId || '')) ? String(t.projectId) : '';
      const dir = projectId ? path.join(PRODUCTS_DIR, projectId) : '';
      const refImages = (Array.isArray(t.referenceFileNames) ? t.referenceFileNames : [])
        .filter((f: unknown) => typeof f === 'string' && f)
        .map((f: string) => (dir ? path.join(dir, path.basename(f)) : ''))
        .filter((p: string) => p && fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p));
      const assets = Array.isArray(t.assets) ? t.assets.slice(0, 30) : [];

      if (createType === 'product') {
        const hasAssetImage = refImages.length > 0 || assets.some((a: any) => a?.kind === 'image');
        if (!hasAssetImage) {
          return respond(res, 400, { loi: 'Video tạo sản phẩm bắt buộc phải có ít nhất 1 ảnh mẫu sản phẩm' }, cors);
        }
        const productDurations = [10, 15, 30, 60];
        const duration = productDurations.includes(Number(t.targetDuration)) ? Number(t.targetDuration) : 30;
        const sb = productStoryboardSpec(duration);
        const { gridSize, sheetCount, scenesPerSheet, expectedScenes, gridCode } = sb;
        const perScene = Number((duration / expectedScenes).toFixed(2));
        const systemPrompt = withVideoDirectorSystemPrompt(
          `Bạn là đạo diễn storyboard video sản phẩm theo lưới ảnh ${gridCode}. `
          + `Hãy tạo ĐÚNG ${expectedScenes} cảnh liên tiếp (${sheetCount === 2 ? `2 bảng storyboard ${gridCode}: Bảng 1 gồm cảnh 1-${scenesPerSheet}, Bảng 2 gồm cảnh ${scenesPerSheet + 1}-${expectedScenes}` : `1 bảng storyboard ${gridCode} gồm cảnh 1-${scenesPerSheet}`}) cho video thời lượng ${duration} giây. `
          + `Mọi cảnh phải bám sát ngoại hình sản phẩm trong ảnh mẫu, đa dạng góc quay (cận chất liệu, góc nghiêng, bối cảnh sử dụng, bàn tay tương tác, chi tiết nổi bật, gói hàng/CTA). `
          + `Trả về DUY NHẤT JSON {"scenes":[{"duration":${perScene},"narration":"lời thoại ngắn vừa nhịp (có thể rỗng ở các cảnh chuyển nhanh nếu video 10-15s)","visualPrompt":"mô tả cực kỳ cụ thể bằng tiếng Anh hoặc Việt cho 1 ô trong lưới storyboard ${gridCode}, giữ đúng sản phẩm mẫu","motionPrompt":"prompt VIDEO cho cảnh này bằng tiếng Anh: chuyển động máy quay + hành động của sản phẩm/bàn tay trong ${perScene} giây, 1-2 câu, nối mạch với cảnh trước/sau"}]}. `
          + `Phải trả ĐÚNG ${expectedScenes} phần tử trong mảng scenes.`
        );
        const userPrompt = [
          `Sản phẩm: ${topic.slice(0, 200)}`,
          `Định dạng: ${t.format || '9:16'} · Thời lượng mục tiêu: ${duration} giây · Số bảng ${gridCode}: ${sheetCount} · Tổng số cảnh bắt buộc: ${expectedScenes} (~${perScene}s/cảnh)`,
          targetAudience ? `Khách hàng mục tiêu:\n${targetAudience.slice(0, 600)}` : '',
          painPoints ? `Vấn đề / nỗi đau khách hàng:\n${painPoints.slice(0, 1000)}` : '',
          contentAngle ? `Góc nội dung / gợi ý dựng video:\n${contentAngle.slice(0, 1200)}` : '',
          hook ? `Câu mở (Hook):\n${hook}` : '',
          body ? `Nội dung chính:\n${body}` : '',
          cta ? `Lời kêu gọi hành động (CTA):\n${cta}` : '',
          assets.length ? `Ảnh mẫu sản phẩm: ${assets.map((a: any) => a.name).join(', ')}` : '',
        ].filter(Boolean).join('\n\n');
        const parsed = await callAiJson(systemPrompt, userPrompt, refImages, scenesSchema);
        const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
        const scenes = Array.from({ length: expectedScenes }, (_, idx) => {
          const s = rawScenes[idx] || {};
          const fallbackPrompt = `${topic || 'Product'} shot ${idx + 1}/${expectedScenes}, consistent with reference product photo, studio lighting`;
          return {
            id: randomBytes(6).toString('hex'),
            duration: perScene,
            narration: String(s?.narration || '').trim().slice(0, 300),
            visualPrompt: String(s?.visualPrompt || fallbackPrompt).trim().slice(0, 450),
            motionPrompt: String(s?.motionPrompt || 'Smooth cinematic camera movement around the product, natural subtle motion').trim().slice(0, 350),
            suggestedAsset: '',
            sheetIndex: Math.floor(idx / scenesPerSheet),
            tileIndex: idx % scenesPerSheet,
            order: idx,
          };
        });
        return respond(res, 200, { scenes, sheetCount, gridSize, scenesPerSheet, expectedScenes, targetDuration: duration }, cors);
      }

      if (createType === 'long') {
        const duration = Math.min(600, Math.max(30, Number(t.targetDuration) || 90));
        const sceneDuration = Math.max(5, Math.min(10, Math.round(Number(t.sceneDuration) || 6)));
        const targetCount = Math.max(3, Math.min(60, Number(t.sceneCount) || Math.round(duration / sceneDuration)));
        const systemPrompt = withVideoDirectorSystemPrompt(
          'Bạn là đạo diễn sản xuất video dài bằng AI theo quy trình từng phân cảnh (scene). '
          + 'Mỗi scene sẽ được tạo 1 ảnh keyframe từ ảnh tham chiếu + mô tả phân cảnh, sau đó biến ảnh đó thành 1 video ngắn 5 đến 10 giây rồi ghép lại. '
          + `Hãy chia kịch bản thành khoảng ${targetCount} scene mạch lạc (mỗi scene dài từ 5 đến 10 giây, tổng xấp xỉ ${duration} giây). `
          + 'Trả về DUY NHẤT JSON {"scenes":[{"duration":6,"narration":"lời thoại vừa đọc trong 5-10 giây","visualPrompt":"mô tả chi tiết khung hình tĩnh keyframe đầu cảnh, nhất quán nhân vật/sản phẩm/bối cảnh với ảnh tham chiếu","motionPrompt":"mô tả chuyển động camera và hành động trong 5-10 giây","suggestedAssets":["tên tệp ảnh tham chiếu phù hợp"]}]}.'
        );
        const userPrompt = [
          `Chủ đề video dài: ${topic.slice(0, 200)}`,
          `Định dạng: ${t.format || '16:9'} · Tổng thời lượng: ~${duration} giây · Thời lượng mỗi scene: 5–10 giây (mục tiêu ${sceneDuration}s/scene, khoảng ${targetCount} scene)`,
          targetAudience ? `Khách hàng mục tiêu:\n${targetAudience.slice(0, 600)}` : '',
          painPoints ? `Vấn đề / nỗi đau khách hàng:\n${painPoints.slice(0, 1000)}` : '',
          contentAngle ? `Góc nội dung / gợi ý dựng video:\n${contentAngle.slice(0, 1200)}` : '',
          hook ? `Mở đầu:\n${hook}` : '',
          body ? `Nội dung chính:\n${body}` : '',
          cta ? `Kết thúc / CTA:\n${cta}` : '',
          assets.length ? `Danh sách ảnh tham chiếu đã tải lên: ${assets.map((a: any) => `${a.name} (${a.kind})`).join(', ')}` : 'Chưa có ảnh tham chiếu tải lên.',
        ].filter(Boolean).join('\n\n');
        const parsed = await callAiJson(systemPrompt, userPrompt, refImages, scenesSchema);
        const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
        const scenes = rawScenes.slice(0, 60).map((s: any, idx: number) => ({
          id: randomBytes(6).toString('hex'),
          duration: Math.max(5, Math.min(10, Math.round(Number(s?.duration) || sceneDuration))),
          narration: String(s?.narration || '').trim().slice(0, 500),
          visualPrompt: String(s?.visualPrompt || '').trim().slice(0, 500),
          motionPrompt: String(s?.motionPrompt || 'Smooth cinematic camera motion, natural subtle movement').trim().slice(0, 350),
          suggestedAssets: Array.isArray(s?.suggestedAssets) ? s.suggestedAssets.map(String).slice(0, 6) : [],
          suggestedAsset: String(s?.suggestedAsset || s?.suggestedAssets?.[0] || '').trim(),
          order: idx,
        })).filter((s: any) => s.narration || s.visualPrompt);
        return respond(res, 200, { scenes, targetDuration: duration, sceneDuration }, cors);
      }

      const duration = Math.min(180, Math.max(15, Number(t.targetDuration) || 35));
      const systemPrompt = withVideoDirectorSystemPrompt(
        'Bạn chia kịch bản thành storyboard theo từng cảnh cho video bán hàng. '
        + 'Trả về DUY NHẤT JSON {"scenes":[{"duration":4,"narration":"lời thoại đọc","visualPrompt":"mô tả hình ảnh/cảnh quay cụ thể","suggestedAsset":"tên tệp tư liệu khớp hoặc chuỗi rỗng"}]}. '
        + 'Tạo 4-9 cảnh sao cho tổng duration xấp xỉ thời lượng mục tiêu.'
      );
      const userPrompt = [
        `Chủ đề: ${topic.slice(0, 200)}`,
        `Định dạng: ${t.format || '9:16'} · Thời lượng mục tiêu: ${duration} giây`,
        targetAudience ? `Khách hàng mục tiêu:\n${targetAudience.slice(0, 600)}` : '',
        painPoints ? `Vấn đề / nỗi đau khách hàng:\n${painPoints.slice(0, 1000)}` : '',
        contentAngle ? `Góc nội dung / gợi ý dựng video:\n${contentAngle.slice(0, 1200)}` : '',
        hook ? `Câu mở (Hook):\n${hook}` : '',
        body ? `Nội dung chính:\n${body}` : '',
        cta ? `Lời kêu gọi hành động (CTA):\n${cta}` : '',
        assets.length ? `Tư liệu doanh nghiệp đã tải lên: ${assets.map((a: any) => `${a.name} (${a.kind})`).join(', ')}` : 'Chưa có tư liệu tải lên.',
      ].filter(Boolean).join('\n\n');
      const parsed = await callAiJson(systemPrompt, userPrompt, [], scenesSchema);
      const rawScenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
      const scenes = rawScenes.slice(0, 20).map((s: any, idx: number) => ({
        id: randomBytes(6).toString('hex'),
        duration: Math.max(2, Math.min(20, Math.round(Number(s?.duration) || 4))),
        narration: String(s?.narration || '').trim(),
        visualPrompt: String(s?.visualPrompt || '').trim().slice(0, 400),
        suggestedAsset: String(s?.suggestedAsset || '').trim(),
        order: idx,
      })).filter((s: any) => s.narration || s.visualPrompt);
      return respond(res, 200, { scenes }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { loi: e instanceof Error ? e.message : 'Không tạo được storyboard' }, cors);
    }
  }

  @Post("create/storyboard-sheet")
  @Dung()
  async createStoryboardSheet(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để tạo ảnh storyboard' }, cors);
    try {
      const t = await readJsonBody(req, 131072);
      const projectId = String(t.projectId || '');
      const sheetIndex = Math.max(0, Math.min(1, Number(t.sheetIndex) || 0));
      const format = ['9:16', '1:1', '16:9'].includes(String(t.format)) ? String(t.format) : '9:16';
      const topic = String(t.topic || '').trim().slice(0, 200);
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { loi: 'Mã bản nháp không hợp lệ' }, cors);

      const rawScenesInput = Array.isArray(t.scenes) ? t.scenes : [];
      const gridSize = resolveGridSize(t, rawScenesInput.length);
      const panelCount = gridSize * gridSize;
      const gridLabel = gridLabelOf(gridSize);
      const gridCode = gridCodeOf(gridSize);

      const webMedia = getWebMediaStatus();
      if (!webMedia.ready) {
        return respond(res, 400, { loi: webMedia.problem || `Chưa cấu hình Browser AI web ở Cài đặt để tạo ảnh storyboard ${gridLabel}` }, cors);
      }

      const dir = path.join(PRODUCTS_DIR, projectId);
      fs.mkdirSync(dir, { recursive: true });
      const refPaths = (Array.isArray(t.referenceFileNames) ? t.referenceFileNames : [])
        .filter((f: unknown) => typeof f === 'string' && f)
        .map((f: string) => path.join(dir, path.basename(f)))
        .filter((p: string) => fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p));
      if (!refPaths.length) {
        return respond(res, 400, { loi: `Cần ít nhất 1 ảnh mẫu sản phẩm để tạo storyboard ${gridLabel}` }, cors);
      }

      const rawScenes = rawScenesInput.slice(0, panelCount);
      if (!rawScenes.length) return respond(res, 400, { loi: 'Chưa có danh sách cảnh cho bảng storyboard này' }, cors);

      const panelLines = Array.from({ length: panelCount }, (_, i) => {
        const row = Math.floor(i / gridSize) + 1;
        const col = (i % gridSize) + 1;
        const sc = rawScenes[i];
        const desc = String(sc?.visualPrompt || sc?.narration || `${topic || 'Product'} showcase angle ${i + 1}`).trim().slice(0, 180);
        return `Row ${row} Col ${col}: ${desc}`;
      }).join('\n');

      const prompt = [
        `Hãy tạo MỘT ảnh lưới storyboard ${gridCode} (${gridSize} cột × ${gridSize} hàng = ${panelCount} khung hình đều nhau, tỉ lệ khung hình ${format}) cho video quảng cáo sản phẩm${topic ? ` "${topic}"` : ''}. Chỉ tạo ảnh, không cần giải thích.`,
        `CRITICAL LAYOUT RULES: Strictly ${gridSize} columns by ${gridSize} rows, identical cell dimensions, edge-to-edge full-bleed panels, NO thick borders, NO margins, NO panel numbers, NO captions, NO text, NO watermarks.`,
        'PRODUCT CONSISTENCY: Keep the exact same product design, colors, shape, and proportions from the attached reference product photo(s) across every panel. Photorealistic commercial studio & lifestyle photography.',
        `Storyboard Sheet #${sheetIndex + 1} (${panelCount} sequential shots):`,
        panelLines,
      ].join('\n');

      const generated = await makeWebChatMedia('image', prompt, { files: refPaths.slice(0, 3) });
      const ext = /jpe?g/i.test(generated.type) ? 'jpg' : /webp/i.test(generated.type) ? 'webp' : 'png';

      const token = randomBytes(5).toString('hex');
      const sheetFileName = `sb-sheet-${sheetIndex}-${token}.${ext}`;
      const sheetFullPath = path.join(dir, sheetFileName);
      fs.writeFileSync(sheetFullPath, generated.buf);

      const tiles = sliceGrid(sheetFullPath, dir, `sb-s${sheetIndex}-${token}`, gridSize, true).map((tile) => ({
        ...tile,
        url: `/create/assets/${projectId}/${encodeURIComponent(tile.fileName)}`,
      }));

      return respond(res, 200, {
        ok: true,
        sheetIndex,
        gridSize,
        sheetFileName,
        sheetUrl: `/create/assets/${projectId}/${encodeURIComponent(sheetFileName)}`,
        tiles,
        provider: generated.provider,
      }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { loi: e instanceof Error ? e.message : 'Tạo ảnh storyboard lỗi' }, cors);
    }
  }

  // Video sản phẩm: đưa prompt video của cả bảng (kèm ảnh storyboard 3×3 / 4×4 / 5×5) cho AI video đã chọn ở Cài đặt, AI tự dựng clip.
  @Post("create/storyboard-video")
  @Dung()
  async createStoryboardVideo(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để tạo video AI' }, cors);
    try {
      const t = await readJsonBody(req, 131072);
      const projectId = String(t.projectId || '');
      const sheetIndex = Math.max(0, Math.min(1, Number(t.sheetIndex) || 0));
      const format = ['9:16', '1:1', '16:9'].includes(String(t.format)) ? String(t.format) : '9:16';
      const topic = String(t.topic || '').trim().slice(0, 200);
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { loi: 'Mã bản nháp không hợp lệ' }, cors);

      const rawScenesInput = Array.isArray(t.scenes) ? t.scenes : [];
      const gridSize = resolveGridSize(t, rawScenesInput.length);
      const panelCount = gridSize * gridSize;
      const gridLabel = gridLabelOf(gridSize);
      const gridCode = gridCodeOf(gridSize);

      const webVideo = getWebVideoStatus();
      if (!webVideo.ready) return respond(res, 400, { loi: webVideo.problem || 'Chưa cấu hình Browser AI web ở Cài đặt để tạo video AI' }, cors);

      const dir = path.join(PRODUCTS_DIR, projectId);
      const sheetPath = path.join(dir, path.basename(String(t.sheetFileName || '')));
      if (!/\.(jpe?g|png|webp)$/i.test(sheetPath) || !fs.existsSync(sheetPath)) {
        return respond(res, 400, { loi: `Chưa có ảnh storyboard ${gridLabel} của bảng này — tạo ảnh storyboard trước` }, cors);
      }
      const rawScenes = rawScenesInput.slice(0, panelCount);
      if (!rawScenes.length) return respond(res, 400, { loi: 'Chưa có danh sách cảnh cho bảng này' }, cors);

      let clock = 0;
      const shots = rawScenes.map((sc: any, i: number) => {
        const sec = Math.max(0.4, Number(sc?.duration) || 1);
        const span = `${clock.toFixed(1)}–${(clock + sec).toFixed(1)}s`;
        clock += sec;
        const motion = String(sc?.motionPrompt || '').trim().slice(0, 350);
        const look = String(sc?.visualPrompt || '').trim().slice(0, 200);
        return `Shot ${i + 1} (${span}, row ${Math.floor(i / gridSize) + 1} col ${(i % gridSize) + 1}): ${motion || look}${motion && look ? ` — frame: ${look}` : ''}`;
      });
      const total = Math.round(clock);
      const contentPrompt = [
        `Video quảng cáo sản phẩm${topic ? ` "${topic}"` : ''} dài khoảng ${total} giây, tỉ lệ ${format}.`,
        `Ảnh đính kèm là storyboard lưới ${gridCode} (${panelCount} khung, đọc từ trái sang phải, từ trên xuống dưới). Video phải đi lần lượt qua đúng ${rawScenes.length} shot theo thứ tự, giữ nguyên sản phẩm, màu sắc, bố cục và ánh sáng của từng khung.`,
        'Chi tiết từng shot:',
        ...shots,
      ].join('\n');
      const prompt = buildVideoGenerationPrompt(contentPrompt, {
        duration: total,
        aspectRatio: format,
        mode: 'storyboard-grid',
        hasReferenceImage: true,
        targetModel: webVideo.provider,
      });

      const generated = await makeWebChatMedia('video', prompt, { files: [sheetPath] });
      const ext = /webm/i.test(generated.type) ? 'webm' : /quicktime|mov/i.test(generated.type) ? 'mov' : 'mp4';
      const fileName = `aivid-s${sheetIndex}-${randomBytes(5).toString('hex')}.${ext}`;
      fs.writeFileSync(path.join(dir, fileName), generated.buf);
      return respond(res, 200, { ok: true, sheetIndex, gridSize, fileName, url: `/create/assets/${projectId}/${fileName}`, provider: generated.provider }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { loi: e instanceof Error ? e.message : 'Tạo video AI lỗi' }, cors);
    }
  }

  @Post("create/storyboard-slice")
  @Dung()
  async sliceStoryboardSheet(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để cắt ảnh storyboard' }, cors);
    try {
      const t = await readJsonBody(req, 32768);
      const projectId = String(t.projectId || '');
      const sheetIndex = Math.max(0, Math.min(1, Number(t.sheetIndex) || 0));
      const fileName = path.basename(String(t.fileName || ''));
      const gridSize = resolveGridSize(t);
      const gridLabel = gridLabelOf(gridSize);
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { loi: 'Mã bản nháp không hợp lệ' }, cors);
      if (!fileName || !/\.(jpe?g|png|webp)$/i.test(fileName)) return respond(res, 400, { loi: `Cần tệp ảnh storyboard ${gridLabel} hợp lệ` }, cors);

      const dir = path.join(PRODUCTS_DIR, projectId);
      const fullPath = path.join(dir, fileName);
      if (!fs.existsSync(fullPath)) return respond(res, 404, { loi: 'Không thấy tệp ảnh storyboard để cắt' }, cors);

      const token = randomBytes(5).toString('hex');
      const tiles = sliceGrid(fullPath, dir, `sb-s${sheetIndex}-${token}`, gridSize, false).map((tile) => ({
        ...tile,
        url: `/create/assets/${projectId}/${encodeURIComponent(tile.fileName)}`,
      }));

      return respond(res, 200, {
        ok: true,
        sheetIndex,
        gridSize,
        sheetFileName: fileName,
        sheetUrl: `/create/assets/${projectId}/${encodeURIComponent(fileName)}`,
        tiles,
      }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 500, { loi: e instanceof Error ? e.message : 'Cắt ảnh storyboard lỗi' }, cors);
    }
  }

  @Post("create/scene-media")
  @Dung()
  async prepareSceneMedia(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để tạo ảnh/video AI' }, cors);
    try {
      const t = await readJsonBody(req, 65536);
      const projectId = String(t.projectId || '');
      const source = String(t.source || 'ai-image');
      const prompt = String(t.prompt || '').trim();
      const motionPrompt = String(t.motionPrompt || '').trim();
      const format = ['9:16', '1:1', '16:9'].includes(String(t.format)) ? String(t.format) : '9:16';
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { loi: 'Mã bản nháp không hợp lệ' }, cors);
      if (!prompt && !motionPrompt) return respond(res, 400, { loi: 'Nhập mô tả hình ảnh cho cảnh trước' }, cors);
      const dir = path.join(PRODUCTS_DIR, projectId);
      fs.mkdirSync(dir, { recursive: true });

      if (source === 'ai-image') {
        const webMedia = getWebMediaStatus();
        if (!webMedia.ready) {
          return respond(res, 400, { loi: webMedia.problem || 'Chưa cấu hình Browser AI web ở Cài đặt để tạo ảnh AI' }, cors);
        }
        const refPaths = (Array.isArray(t.referenceFileNames) ? t.referenceFileNames : [])
          .filter((f: unknown) => typeof f === 'string' && f)
          .map((f: string) => path.join(dir, path.basename(f)))
          .filter((p: string) => fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p))
          .slice(0, 4);
        const imagePrompt = [
          `Hãy tạo một ảnh theo mô tả sau, tỉ lệ khung hình ${format}. Chỉ tạo ảnh, không cần giải thích.`,
          refPaths.length ? 'Giữ đúng ngoại hình nhân vật, sản phẩm và phong cách từ ảnh tham chiếu đính kèm.' : '',
          `${prompt}, photorealistic, clean lighting, no text, no watermark`,
        ].filter(Boolean).join('\n');

        const generated = await makeWebChatMedia('image', imagePrompt, { files: refPaths });
        const ext = /jpe?g/i.test(generated.type) ? 'jpg' : /webp/i.test(generated.type) ? 'webp' : 'png';
        const fileName = `ai-${randomBytes(6).toString('hex')}.${ext}`;
        fs.writeFileSync(path.join(dir, fileName), generated.buf);
        return respond(res, 200, { ok: true, kind: 'image', fileName, url: `/create/assets/${projectId}/${fileName}`, provider: generated.provider }, cors);
      }

      if (source === 'ai-video') {
        const webVideo = getWebVideoStatus();
        if (!webVideo.ready) {
          return respond(res, 400, { loi: webVideo.problem || 'Chưa cấu hình Browser AI web ở Cài đặt để tạo video AI' }, cors);
        }
        const requestedDuration = Math.max(5, Math.min(10, Math.round(Number(t.duration) || 5)));
        const imageFileName = typeof t.imageFileName === 'string' && t.imageFileName ? path.basename(t.imageFileName) : '';
        const imageFullPath = imageFileName ? path.join(dir, imageFileName) : '';
        const hasSceneImage = !!(imageFullPath && fs.existsSync(imageFullPath) && /\.(jpe?g|png|webp)$/i.test(imageFullPath));
        const contentPrompt = [
          motionPrompt ? `Chuyển động camera & hành động: ${motionPrompt}` : '',
          prompt ? `Mô tả bối cảnh: ${prompt}` : '',
        ].filter(Boolean).join('\n');
        const videoPrompt = buildVideoGenerationPrompt(contentPrompt, {
          duration: requestedDuration,
          aspectRatio: format,
          mode: hasSceneImage ? 'image-to-video' : 'single',
          hasReferenceImage: hasSceneImage,
          targetModel: webVideo.provider,
        });

        const generated = await makeWebChatMedia('video', videoPrompt, {
          files: hasSceneImage ? [imageFullPath] : undefined,
        });
        const ext = /webm/i.test(generated.type) ? 'webm' : /quicktime|mov/i.test(generated.type) ? 'mov' : 'mp4';
        const fileName = `aivid-${randomBytes(6).toString('hex')}.${ext}`;
        fs.writeFileSync(path.join(dir, fileName), generated.buf);
        return respond(res, 200, {
          ok: true,
          kind: 'video',
          fileName,
          url: `/create/assets/${projectId}/${fileName}`,
          duration: requestedDuration,
          provider: generated.provider,
        }, cors);
      }

      return respond(res, 400, { loi: 'Nguồn tạo tư liệu không hợp lệ' }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { loi: e instanceof Error ? e.message : 'Chuẩn bị clip lỗi' }, cors);
    }
  }

  @Post("create/hook-variants")
  @Dung()
  async createHookVariants(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để tạo biến thể hook' }, cors);
    try {
      const t = await readJsonBody(req, 65536);
      const topic = String(t.topic || '').trim();
      const body = String(t.body || '').trim();
      const cta = String(t.cta || '').trim();
      if (!topic && !body) return respond(res, 400, { loi: 'Nhập chủ đề hoặc nội dung chính trước khi tạo biến thể hook' }, cors);
      const count = clampVariantCount(t.count);
      const systemPrompt =
        'Bạn là chuyên gia viết câu mở (hook) 3 giây đầu cho video bán hàng ngắn tiếng Việt. '
        + `Hãy tạo đúng ${count} biến thể hook khác nhau hoàn toàn về góc tiếp cận cho cùng một thân bài. `
        + 'Trả về DUY NHẤT JSON dạng {"hooks":[{"text":"lời thoại đọc trong 3 giây đầu","title":"chữ in đậm hiển thị trên màn hình, tối đa 40 ký tự"}]}. '
        + 'Không chèn markdown hay emoji dư thừa.';
      const userPrompt = [
        topic ? `Chủ đề / sản phẩm: ${topic.slice(0, 200)}` : '',
        body ? `Nội dung chính:\n${body.slice(0, 3000)}` : '',
        cta ? `CTA:\n${cta.slice(0, 500)}` : '',
        `Số lượng biến thể hook cần tạo: ${count}`,
      ].filter(Boolean).join('\n\n');
      const parsed = await callAiJson(systemPrompt, userPrompt, [], hooksSchema);
      const hooks = (parsed.hooks as { text: string; title: string }[]).slice(0, count).map((h) => ({
        text: String(h.text || '').trim(),
        title: String(h.title || '').trim().slice(0, 40),
      }));
      return respond(res, 200, { hooks }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { loi: e instanceof Error ? e.message : 'Không tạo được biến thể hook' }, cors);
    }
  }

  @Post("create/render-variants")
  @Dung()
  async renderVariants(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để xuất các bản hook' }, cors);
    try {
      const t = await readJsonBody(req, 262144);
      const projectId = String(t.projectId || '');
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { loi: 'Mã bản nháp không hợp lệ' }, cors);
      const parsedHooks = hooksSchema.safeParse({ hooks: t.hooks });
      if (!parsedHooks.success) return respond(res, 400, { loi: 'Danh sách hook không hợp lệ (mỗi tiêu đề tối đa 40 ký tự)' }, cors);
      const hooks = parsedHooks.data.hooks.slice(0, 10);
      const baseScenes = (Array.isArray(t.scenes) ? t.scenes : []) as SpecSceneInput[];
      if (!baseScenes.length || baseScenes.length > 64) {
        return respond(res, 400, { loi: 'Storyboard cần từ 1 đến 64 cảnh' }, cors);
      }
      const createType = ['product', 'long', 'standard'].includes(String(t.createType)) ? String(t.createType) : 'standard';
      const modeLabel = createType === 'product' ? 'video-san-pham' : createType === 'long' ? 'video-dai' : 'tao-video';
      const ids: string[] = [];
      for (let i = 0; i < hooks.length; i++) {
        const hook = hooks[i];
        const variantScenes = withHook(baseScenes, hook);
        const { dir, spec } = buildRenderSpec({ ...t, scenes: variantScenes, hookText: hook.title }, projectId);
        const id = randomBytes(16).toString('hex');
        const specFile = path.join(dir, `.spec-${id}.json`);
        fs.writeFileSync(specFile, JSON.stringify(spec, null, 2));
        jobs.set(id, {
          trangThai: 'cho',
          nhatKy: [],
          cheDo: modeLabel,
          taoLuc: Date.now(),
          moTa: `hook-${i + 1} · ${hook.title}`.slice(0, 80),
        });
        queue.push({ id, thamSo: { specFile } });
        ids.push(id);
      }
      runNext();
      return respond(res, 200, { ids }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 500, { loi: e instanceof Error ? e.message : 'Không xếp được lệnh xuất các bản hook' }, cors);
    }
  }

  @Post("create/render")
  @Dung()
  async renderStoryboard(ctx: DungContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { loi: 'Mở Video Studio trên máy để xuất video' }, cors);
    try {
      const t = await readJsonBody(req, 262144);
      const projectId = String(t.projectId || '');
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { loi: 'Mã bản nháp không hợp lệ' }, cors);
      const { dir, spec } = buildRenderSpec(t, projectId);
      const id = randomBytes(16).toString('hex');
      const specFile = path.join(dir, `.spec-${id}.json`);
      fs.writeFileSync(specFile, JSON.stringify(spec, null, 2));
      const modeLabel = spec.createType === 'product' ? 'video-san-pham' : spec.createType === 'long' ? 'video-dai' : 'tao-video';
      jobs.set(id, { trangThai: 'cho', nhatKy: [], cheDo: modeLabel, taoLuc: Date.now(), moTa: String(t.topic || `Storyboard (${spec.scenes.length} cảnh)`).slice(0, 80) });
      queue.push({ id, thamSo: { specFile } });
      runNext();
      return respond(res, 200, { id, truoc: queue.length - 1 }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 500, { loi: e instanceof Error ? e.message : 'Không xếp được lệnh xuất video' }, cors);
    }
  }

  @All("{*path}")
  @Dung()
  notFound(ctx: DungContext) { return respond(ctx.res, 404, { loi: 'Không có' }, ctx.cors); }
}
