import { Controller, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { VideoRoute, type VideoRequestContext, ErrorsFilter } from '../gateway.mjs';
import { PRODUCTS_DIR, respond, callAiJson, scriptSchema } from '../service.mjs';
import { type ProductInfo } from '../product-url.mjs';
import { ALL_ANGLES, ANGLES, angleSystemPrompt, angleUserPrompt, anglesSchema, type Angle } from '../angles.mjs';
import { productStoryboardSpec, readJsonBody } from '../create-helpers.mjs';
import { NO_INVENT_RULE } from '../../../infrastructure/business-profile-text.js';
import { shortVideoSeconds } from '../../../infrastructure/video-prompt.js';
import { writeVideoPrompt } from '../prompt-writer.mjs';

/** Video Studio — Góc nhìn và kịch bản. */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoScriptController {
  @Post("create/script-angles")
  @VideoRoute()
  async createScriptAngles(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để tạo kịch bản theo góc' }, cors);
    try {
      const t = await readJsonBody(req, 65536);
      const rawProduct = t.product && typeof t.product === 'object' ? t.product : null;
      const title = String(rawProduct?.title || '').trim();
      if (!title) return respond(res, 400, { error: 'Thiếu thông tin sản phẩm' }, cors);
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
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Không tạo được kịch bản theo góc' }, cors);
    }
  }

  @Post("create/video-prompt")
  @VideoRoute()
  async createVideoPrompt(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để viết prompt' }, cors);
    try {
      const t = await readJsonBody(req, 65536);
      const projectId = /^[0-9a-f]{32}$/.test(String(t.projectId || '')) ? String(t.projectId) : '';
      const dir = projectId ? path.join(PRODUCTS_DIR, projectId) : '';
      const files = (dir && Array.isArray(t.referenceFileNames) ? t.referenceFileNames : [])
        .filter((f: unknown): f is string => typeof f === 'string' && !!f)
        .map((f: string) => path.join(dir, path.basename(f)))
        .filter((p: string) => fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p));
      const text = await writeVideoPrompt({ idea: t.idea, target: t.target, aspectRatio: t.aspectRatio, durationSec: t.durationSec, audio: t.audio, files });
      return respond(res, 200, { text }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Không viết được prompt' }, cors);
    }
  }

  @Post("create/script")
  @VideoRoute()
  async createScript(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để tạo kịch bản' }, cors);
    try {
      const t = await readJsonBody(req, 65536);
      const createType = ['product', 'long', 'standard'].includes(String(t.createType)) ? String(t.createType) : 'standard';
      const topic = String(t.topic || '').trim();
      if (!topic && !String(t.existingScript || '').trim()) {
        return respond(res, 400, { error: 'Nhập chủ đề hoặc kịch bản có sẵn trước' }, cors);
      }
      const projectId = /^[0-9a-f]{32}$/.test(String(t.projectId || '')) ? String(t.projectId) : '';
      const dir = projectId ? path.join(PRODUCTS_DIR, projectId) : '';
      const refImages = (Array.isArray(t.referenceFileNames) ? t.referenceFileNames : [])
        .filter((f: unknown) => typeof f === 'string' && f)
        .map((f: string) => (dir ? path.join(dir, path.basename(f)) : ''))
        .filter((p: string) => p && fs.existsSync(p) && /\.(jpe?g|png|webp)$/i.test(p));

      if (createType === 'product' && !refImages.length) {
        return respond(res, 400, { error: 'Video tạo sản phẩm bắt buộc phải có ít nhất 1 ảnh mẫu sản phẩm' }, cors);
      }

      const productDurations = [10, 15, 30, 60];
      const duration = createType === 'product'
        ? (productDurations.includes(Number(t.targetDuration)) ? Number(t.targetDuration) : 30)
        : createType === 'long'
          ? Math.min(600, Math.max(30, Number(t.targetDuration) || 90))
          : shortVideoSeconds(t.targetDuration);
      const lang = String(t.language || 'vi');
      const systemPrompt = createType === 'product'
        ? 'Bạn là biên kịch video quảng cáo sản phẩm chuyên nghiệp cho doanh nghiệp Việt Nam. '
          + 'Quan sát kỹ ảnh mẫu sản phẩm được gửi kèm để mô tả đúng đặc điểm sản phẩm (không bịa sai màu sắc/kiểu dáng). '
          + 'Trả về DUY NHẤT JSON dạng {"hook":"1 câu mở thu hút","body":"nội dung chính ngắn gọn đúng nhịp thời lượng, mỗi ý xuống dòng","cta":"1 câu kêu gọi hành động rõ ràng"}. '
          + 'Viết tự nhiên để đọc thành tiếng, không chèn ký hiệu markdown hay emoji dư thừa. ' + NO_INVENT_RULE
        : createType === 'long'
          ? 'Bạn là biên kịch video dài (storytelling / giải thích / bán hàng chuyên sâu) cho doanh nghiệp Việt Nam. '
            + 'Trả về DUY NHẤT JSON dạng {"hook":"đoạn mở đầu hấp dẫn 5-10 giây đầu","body":"nội dung triển khai theo từng phân đoạn rõ ràng, mỗi phân đoạn 1-2 câu xuống dòng để dễ chia thành các scene 5-10 giây","cta":"lời kết và kêu gọi hành động rõ ràng"}. '
            + 'Viết tự nhiên để đọc thành tiếng, không chèn ký hiệu markdown hay emoji dư thừa. ' + NO_INVENT_RULE
          : 'Bạn là biên kịch video ngắn cho doanh nghiệp Việt Nam. Trả về DUY NHẤT JSON dạng '
            + '{"hook":"1-2 câu mở thu hút trong 3 giây đầu","body":"nội dung chính ngắn gọn, mỗi ý xuống dòng","cta":"1 câu kêu gọi hành động rõ ràng"}. '
            + 'Viết tự nhiên để đọc thành tiếng, không chèn ký hiệu markdown hay emoji dư thừa. ' + NO_INVENT_RULE;
      const sb = createType === 'product' ? productStoryboardSpec(duration) : null;
      const userPrompt = [
        `Chủ đề / sản phẩm: ${topic || '(theo kịch bản gốc)'}`,
        sb
          ? `Loại video: Video sản phẩm từ ảnh mẫu · Thời lượng chính xác: ${duration} giây (1 storyboard ${sb.gridLabel} = ${sb.expectedScenes} cảnh). Độ dài lời thoại phải vừa khít ${duration} giây.`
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
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Không tạo được kịch bản' }, cors);
    }
  }
}
