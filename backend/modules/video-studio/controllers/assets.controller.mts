import { Controller, Get, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { VideoRoute, type VideoRequestContext, ErrorsFilter } from '../gateway.mjs';
import { PRODUCTS_DIR, respond } from '../service.mjs';
import { claimProject } from '../orchestration/repository.mjs';
import { once } from 'node:events';
import { finished } from 'node:stream/promises';
import { sendFile } from '../../../infrastructure/send-file.js';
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
  @VideoRoute()
  async uploadCreateAsset(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    // Không giới hạn độ dài ở đây: tên tiếng Việt mã hoá phần trăm dài gấp 6-9 lần. Cắt sau khi giải mã.
    const match = /^\/create\/assets\/([0-9a-f]{32})\/([^/]+)$/.exec(u.pathname);
    if (!match) return respond(res, 404, { error: 'Không có' }, cors);
    if (!fromOwnPage) return respond(res, 403, { error: 'Chỉ cho phép tải tư liệu từ giao diện Video Studio trên máy' }, cors);
    const projectId = match[1];
    const cleanName = shortenName(decodeURIComponent(match[2]).replace(/[^\p{L}\p{N}._ -]/gu, '_'));
    const ext = path.extname(cleanName).toLowerCase();
    if (cleanName.startsWith('.') || !Object.hasOwn(ASSET_CONTENT_TYPES, ext)) {
      return respond(res, 400, { error: 'Chỉ nhận ảnh (JPG, PNG, WEBP), video (MP4, MOV, WEBM) hoặc nhạc nền (MP3, M4A)' }, cors);
    }
    const dir = path.join(PRODUCTS_DIR, projectId);
    await claimProject(projectId);
    fs.mkdirSync(dir, { recursive: true });
    if (fs.readdirSync(dir).length >= 240) return respond(res, 413, { error: 'Tối đa 240 tư liệu mỗi bản nháp' }, cors);
    const storedName = `${randomBytes(6).toString('hex')}-${cleanName}`;
    const tmpFile = path.join(dir, `.${randomBytes(6).toString('hex')}`);
    const w = fs.createWriteStream(tmpFile);
    // Lỗi đĩa được giữ lại và báo ở `await written`, thay vì làm sập tiến trình.
    const written = finished(w);
    written.catch(() => {});
    let n = 0;
    try {
      for await (const c of req) {
        n += c.length;
        if (n > 150 * 1024 * 1024) {
          w.destroy(); fs.rmSync(tmpFile, { force: true });
          return respond(res, 413, { error: 'Tệp quá 150MB' }, cors);
        }
        // Đĩa chậm hơn mạng: chờ ghi bớt. `written` báo lỗi nếu đĩa hỏng giữa lúc chờ.
        if (!w.write(c)) await Promise.race([once(w, 'drain'), written]);
      }
      w.end();
      await written;
    } catch (e) {
      // Ngắt tải giữa chừng hoặc đĩa lỗi: không để lại tệp dở.
      w.destroy(); fs.rmSync(tmpFile, { force: true });
      throw e;
    }
    fs.renameSync(tmpFile, path.join(dir, storedName));
    const kind = /^\.(mp4|mov|m4v|webm)$/i.test(ext) ? 'video' : /^\.(mp3|m4a)$/i.test(ext) ? 'audio' : 'image';
    const assetId = await orchestrator?.addUpload(projectId, storedName, cleanName, kind);
    return respond(res, 200, {
      ok: true,
      assetId,
      name: cleanName,
      fileName: storedName,
      kind,
      url: `/create/assets/${projectId}/${encodeURIComponent(storedName)}`,
    }, cors);
  }

  @Get("create/assets/:projectId/:file")
  @VideoRoute()
  getCreateAsset(ctx: VideoRequestContext) {
    const { res, cors, u } = ctx;
    const match = /^\/create\/assets\/([0-9a-f]{32})\/([^/]+)$/.exec(u.pathname);
    if (!match) return respond(res, 404, { error: 'Không có' }, cors);
    const fileName = path.basename(decodeURIComponent(match[2]));
    const full = path.join(PRODUCTS_DIR, match[1], fileName);
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return respond(res, 404, { error: 'Không thấy tư liệu' }, cors);
    const contentType = ASSET_CONTENT_TYPES[path.extname(fileName).toLowerCase()] || 'application/octet-stream';
    return sendFile(res, full, { ...cors, 'Content-Type': contentType, 'Cache-Control': 'no-store' });
  }

  @Post("create/from-url")
  @VideoRoute()
  async createFromUrl(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để đọc link sản phẩm' }, cors);
    try {
      const t = await readJsonBody(req, 16384);
      const rawUrl = String(t.url || '').trim();
      assertProductUrl(rawUrl);
      const product = await fetchProductInfo(rawUrl);
      const projectId = randomBytes(16).toString('hex');
      const dir = path.join(PRODUCTS_DIR, projectId);
      await claimProject(projectId);
      fs.mkdirSync(dir, { recursive: true });
      const referenceFileNames = await downloadProductImages(product.images, dir);
      return respond(res, 200, { projectId, product, referenceFileNames }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Không đọc được trang sản phẩm, hãy tải ảnh lên tay' }, cors);
    }
  }
}
