import { Controller, Get, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { Dung, type DungContext, ErrorsFilter } from '../gateway.mjs';
import { PRODUCTS_DIR, respond } from '../service.mjs';
import { assertProductUrl, downloadProductImages, fetchProductInfo } from '../product-url.mjs';
import { ASSET_CONTENT_TYPES, readJsonBody } from '../create-helpers.mjs';
import { orchestrator } from '../orchestration/worker.mjs';

/** Rút gọn tên gốc (giữ đuôi) để tệp lưu được trên mọi hệ tệp: giới hạn 255 byte UTF-8 ở macOS/Linux. */
function shortenName(name: string) {
  const ext = path.extname(name);
  const stem = [...name.slice(0, name.length - ext.length)].slice(0, 100);
  while (Buffer.byteLength(stem.join('')) > 200) stem.pop();
  return stem.join('') + ext;
}

/** Video Studio — Tệp dự án và tạo từ URL sản phẩm. */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoAssetsController {
  @Post("create/assets/:projectId/:file")
  @Dung()
  async uploadCreateAsset(ctx: DungContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    // Không giới hạn độ dài ở đây: tên tiếng Việt mã hoá phần trăm dài gấp 6-9 lần. Cắt sau khi giải mã.
    const match = /^\/create\/assets\/([0-9a-f]{32})\/([^/]+)$/.exec(u.pathname);
    if (!match) return respond(res, 404, { loi: 'Không có' }, cors);
    if (!fromOwnPage) return respond(res, 403, { loi: 'Chỉ cho phép tải tư liệu từ giao diện Video Studio trên máy' }, cors);
    const projectId = match[1];
    const cleanName = shortenName(decodeURIComponent(match[2]).replace(/[^\p{L}\p{N}._ -]/gu, '_'));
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
    try {
      for await (const c of req) {
        n += c.length;
        if (n > 150 * 1024 * 1024) {
          w.destroy(); fs.rmSync(tmpFile, { force: true });
          return respond(res, 413, { loi: 'Tệp quá 150MB' }, cors);
        }
        w.write(c);
      }
    } catch (e) {
      // Ngắt tải giữa chừng: không để lại tệp dở.
      w.destroy(); fs.rmSync(tmpFile, { force: true });
      throw e;
    }
    await new Promise((done) => w.end(done));
    fs.renameSync(tmpFile, path.join(dir, storedName));
    const kind = /^\.(mp4|mov|m4v|webm)$/i.test(ext) ? 'video' : /^\.(mp3|m4a)$/i.test(ext) ? 'audio' : 'image';
    const assetId = await orchestrator?.addUpload(projectId, storedName, cleanName, kind);
    return respond(res, 200, {
      ok: true,
      assetId,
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
    const match = /^\/create\/assets\/([0-9a-f]{32})\/([^/]+)$/.exec(u.pathname);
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
}
