import { Controller, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { VideoRoute, type VideoRequestContext, ErrorsFilter } from '../gateway.mjs';
import { jobs, queue, runNext, respond, callAiJson, state } from '../service.mjs';
import { clampVariantCount, hooksSchema, withHook, type SpecSceneInput } from '../hook-variants.mjs';
import { readJsonBody, buildRenderSpec } from '../create-helpers.mjs';
import { NO_INVENT_RULE } from '../../../infrastructure/business-profile-text.js';

/** Video Studio — Hook, biến thể và render. */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoRenderController {
  @Post("create/hook-variants")
  @VideoRoute()
  async createHookVariants(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để tạo biến thể hook' }, cors);
    try {
      const t = await readJsonBody(req, 65536);
      const topic = String(t.topic || '').trim();
      const body = String(t.body || '').trim();
      const cta = String(t.cta || '').trim();
      if (!topic && !body) return respond(res, 400, { error: 'Nhập chủ đề hoặc nội dung chính trước khi tạo biến thể hook' }, cors);
      const count = clampVariantCount(t.count);
      const systemPrompt =
        'Bạn là chuyên gia viết câu mở (hook) 3 giây đầu cho video bán hàng ngắn tiếng Việt. '
        + `Hãy tạo đúng ${count} biến thể hook khác nhau hoàn toàn về góc tiếp cận cho cùng một thân bài. `
        + 'Trả về DUY NHẤT JSON dạng {"hooks":[{"text":"lời thoại đọc trong 3 giây đầu","title":"chữ in đậm hiển thị trên màn hình, tối đa 40 ký tự"}]}. '
        + 'Không chèn markdown hay emoji dư thừa. ' + NO_INVENT_RULE;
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
      return respond(res, e?.status || 502, { error: e instanceof Error ? e.message : 'Không tạo được biến thể hook' }, cors);
    }
  }

  @Post("create/render-variants")
  @VideoRoute()
  async renderVariants(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để xuất các bản hook' }, cors);
    try {
      const t = await readJsonBody(req, 262144);
      const projectId = String(t.projectId || '');
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { error: 'Mã bản nháp không hợp lệ' }, cors);
      const parsedHooks = hooksSchema.safeParse({ hooks: t.hooks });
      if (!parsedHooks.success) return respond(res, 400, { error: 'Danh sách hook không hợp lệ (mỗi tiêu đề tối đa 40 ký tự)' }, cors);
      const hooks = parsedHooks.data.hooks.slice(0, 10);
      const baseScenes = (Array.isArray(t.scenes) ? t.scenes : []) as SpecSceneInput[];
      if (!baseScenes.length || baseScenes.length > 64) {
        return respond(res, 400, { error: 'Storyboard cần từ 1 đến 64 cảnh' }, cors);
      }
      const createType = ['product', 'long', 'standard'].includes(String(t.createType)) ? String(t.createType) : 'standard';
      const modeLabel = createType === 'product' ? 'video-san-pham' : createType === 'long' ? 'video-dai' : 'tao-video';
      // Ghi đủ spec rồi mới xếp hàng: lỗi giữa chừng không để lại việc mồ côi hay việc trùng khi thử lại.
      const batch: { id: string; specFile: string; description: string }[] = [];
      try {
        for (let i = 0; i < hooks.length; i++) {
          const hook = hooks[i];
          const variantScenes = withHook(baseScenes, hook);
          const { dir, spec } = buildRenderSpec({ ...t, scenes: variantScenes, hookText: hook.title }, projectId);
          const id = randomBytes(16).toString('hex');
          const specFile = path.join(dir, `.spec-${id}.json`);
          batch.push({ id, specFile, description: `hook-${i + 1} · ${hook.title}`.slice(0, 80) });
          fs.writeFileSync(specFile, JSON.stringify(spec, null, 2));
        }
      } catch (e) {
        for (const { specFile } of batch) fs.rmSync(specFile, { force: true });
        throw e;
      }
      for (const { id, specFile, description } of batch) {
        jobs.set(id, { status: 'pending', logs: [], mode: modeLabel, createdAt: Date.now(), description });
        queue.push({ id, parameters: { specFile } });
      }
      const ids = batch.map(({ id }) => id);
      runNext();
      return respond(res, 200, { ids }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 500, { error: e instanceof Error ? e.message : 'Không xếp được lệnh xuất các bản hook' }, cors);
    }
  }

  @Post("create/render")
  @VideoRoute()
  async renderStoryboard(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để xuất video' }, cors);
    try {
      const t = await readJsonBody(req, 262144);
      const projectId = String(t.projectId || '');
      if (!/^[0-9a-f]{32}$/.test(projectId)) return respond(res, 400, { error: 'Mã bản nháp không hợp lệ' }, cors);
      const { dir, spec } = buildRenderSpec(t, projectId);
      const id = randomBytes(16).toString('hex');
      const specFile = path.join(dir, `.spec-${id}.json`);
      fs.writeFileSync(specFile, JSON.stringify(spec, null, 2));
      const modeLabel = spec.createType === 'product' ? 'video-san-pham' : spec.createType === 'long' ? 'video-dai' : 'tao-video';
      jobs.set(id, { status: 'pending', logs: [], mode: modeLabel, createdAt: Date.now(), description: String(t.topic || `Storyboard (${spec.scenes.length} cảnh)`).slice(0, 80) });
      const jobsAhead = queue.length + (state.isRunning ? 1 : 0); // tính trước khi runNext lấy việc ra khỏi hàng
      queue.push({ id, parameters: { specFile } });
      runNext();
      return respond(res, 200, { id, jobsAhead }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 500, { error: e instanceof Error ? e.message : 'Không xếp được lệnh xuất video' }, cors);
    }
  }
}
