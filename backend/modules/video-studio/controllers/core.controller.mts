import { All, Controller, Delete, Get, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { getWebChatStatus, getWebMediaStatus, getWebVideoStatus, researchMarket } from '../trend-research.mjs';
import { VideoRoute, type VideoRequestContext, ErrorsFilter } from '../gateway.mjs';
import { readJsonBody } from '../create-helpers.mjs';
import { OUTPUT_DIR, jobs, queue, processes, killRender, checkSearchQuery, respond, state, capabilities, removeJobFiles } from '../service.mjs';
import { sendFile } from '../../../infrastructure/send-file.js';
import { stopAiEdit } from '../ai-edit.mjs';
import { defaultVoice, listVoices } from '../voices.mjs';
import { startRemix } from '../remix.mjs';
import { deleteProject, deleteVideo, listProjects, listVideos } from '../library.mjs';
import { inCurrentField } from '../../../infrastructure/fields.js';

async function remove({ res, cors, fromOwnPage }: VideoRequestContext, action: () => Promise<void>) {
  if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để xoá' }, cors);
  try {
    await action();
    return respond(res, 200, { ok: true }, cors);
  } catch (e: any) {
    if (e?.status) return respond(res, e.status, { error: e.message }, cors);
    // Windows không cho xoá tệp đang mở ở chương trình khác.
    if (['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY'].includes(e?.code)) return respond(res, 409, { error: 'Tệp đang được mở ở nơi khác, đóng lại rồi xoá tiếp' }, cors);
    throw e;
  }
}

/** Video Studio — Trạng thái, tìm kiếm, kết quả và tệp video. */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoCoreController {
  @All("machine")
  @VideoRoute()
  machine(ctx: VideoRequestContext) {
    const { res, cors, u } = ctx;
    if (u.pathname === '/machine') {
      return respond(res, 200, {
        browserAI: getWebChatStatus(),
        browserImageAI: getWebMediaStatus(),
        browserVideoAI: getWebVideoStatus(),
        folder: OUTPUT_DIR,
        capabilities: { ...capabilities(), voices: listVoices(), defaultVoice: defaultVoice() },
      }, cors);
    }
    return respond(res, 404, { error: 'Không có' }, cors);
  }

  @Post("search")
  @VideoRoute()
  async search(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage, u } = ctx;
    if (req.method === 'POST' && u.pathname === '/search') {
      if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để dùng AI trình duyệt đã cấu hình' }, cors);
      const webChat = getWebChatStatus();
      if (!webChat.ready) return respond(res, 400, { error: webChat.problem || 'Chưa cấu hình AI trình duyệt ở Cài đặt' }, cors);
      let t; try { t = await readJsonBody(req, 32768); } catch (e: any) { return respond(res, e?.status || 400, { error: e instanceof Error ? e.message : 'JSON hỏng' }, cors); }
      if (typeof t.keywords !== 'string' || !t.keywords.trim() || t.keywords.length > 200) return respond(res, 400, { error: 'Nhập từ khoá' }, cors);
      const q = { keywords: t.keywords.trim(), direction: t.direction, frame: t.frame, duration: t.duration, region: t.region, competitors: t.competitors, brand: t.brand, documents: t.documents, platform: t.platform };
      const error = checkSearchQuery(q); if (error) return respond(res, 400, { error: error }, cors);
      try {
        const { total, items, trending, query: query, error: platformError, report, provider } = await researchMarket(q);
        return respond(res, 200, { total, items: items.slice(0, 30), trending, query: query, platformError, report, provider }, cors);
      } catch (e) {
        return respond(res, 502, { error: e instanceof Error ? e.message : 'Nghiên cứu lỗi' }, cors);
      }
    }
    return respond(res, 404, { error: 'Không có' }, cors);
  }

  @Post("remix")
  @VideoRoute()
  async remix(ctx: VideoRequestContext) {
    const { req, res, cors, fromOwnPage } = ctx;
    if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để tải và dựng lại video' }, cors);
    try {
      return respond(res, 200, { ok: true, jobId: startRemix(await readJsonBody(req, 32768)) }, cors);
    } catch (e: any) {
      return respond(res, e?.status || 500, { error: e instanceof Error ? e.message : 'Dựng lại lỗi' }, cors);
    }
  }

  @Get("results")
  @VideoRoute()
  async results(ctx: VideoRequestContext) {
    const { req, res, cors, u } = ctx;
    if (req.method === 'GET' && u.pathname === '/results') {
      // Việc đang chờ hoặc đang chạy luôn có mặt để còn nút Dừng; việc đã xong chỉ giữ trong 20 mục mới nhất.
      const recentJobs = [...jobs].reverse().filter(([, v]) => inCurrentField(v)).filter(([, v], i) => i < 20 || v.status === 'pending' || v.status === 'running').map(([id, v]) => ({
        id,
        status: v.status,
        mode: v.mode || '',
        last: v.logs.at(-1) || '',
        error: v.error || '',
        file: v.file || '',
        description: v.description || '',
      }));
      return respond(res, 200, { items: await listVideos(), recentJobs }, cors);
    }
    return respond(res, 404, { error: 'Không có' }, cors);
  }

  @All("health")
  @VideoRoute()
  health(ctx: VideoRequestContext) {
    const { res, cors, u } = ctx;
    if (u.pathname === '/health') return respond(res, 200, { ok: true, running: state.isRunning, hang: queue.length }, cors);
    return respond(res, 404, { error: 'Không có' }, cors);
  }

  @Post("jobs/:id/stop")
  @VideoRoute()
  stopJob(ctx: VideoRequestContext) {
    const { req, res, cors, u } = ctx;
    const stopMatch = req.method === 'POST' && /^\/jobs\/([0-9a-f]{32})\/stop$/.exec(u.pathname);
    if (stopMatch) {
      const v = jobs.get(stopMatch[1]); if (!v) return respond(res, 404, { error: 'Không có việc này' }, cors);
      const i = queue.findIndex((h) => h.id === stopMatch[1]); if (i >= 0) removeJobFiles(stopMatch[1], queue.splice(i, 1)[0].parameters.specFile);
      if (v.status === 'pending' || v.status === 'running') {
        v.status = 'stopped';
        v.error = 'Đã dừng';
        const tt = processes.get(stopMatch[1]);
        if (tt) killRender(tt);
        stopAiEdit(stopMatch[1]);
      }
      return respond(res, 200, v, cors);
    }
    return respond(res, 404, { error: 'Không có' }, cors);
  }

  @All("jobs/:id")
  @VideoRoute()
  job(ctx: VideoRequestContext) {
    const { res, cors, u } = ctx;
    const m = /^\/jobs\/([0-9a-f]{32})$/.exec(u.pathname);
    if (m) return jobs.has(m[1]) ? respond(res, 200, jobs.get(m[1]), cors) : respond(res, 404, { error: 'Không có việc này' }, cors);
    return respond(res, 404, { error: 'Không có' }, cors);
  }

  @Get("create/projects")
  @VideoRoute()
  async projects({ res, cors }: VideoRequestContext) {
    return respond(res, 200, { projects: await listProjects() }, cors);
  }

  @Delete("create/projects/:id")
  @VideoRoute()
  removeProject(ctx: VideoRequestContext) {
    return remove(ctx, () => deleteProject(ctx.u.pathname.replace('/create/projects/', '')));
  }

  // Đứng trước @All cùng đường dẫn, nếu không DELETE sẽ trả về chính tệp video.
  @Delete("files/:name")
  @VideoRoute()
  removeVideo(ctx: VideoRequestContext) {
    return remove(ctx, () => deleteVideo(ctx.u.pathname.replace('/files/', '')));
  }

  @All("files/:name")
  @VideoRoute()
  videoFile(ctx: VideoRequestContext) {
    const { res, cors, u } = ctx;
    const f = /^\/files\/([0-9a-f]{32}\.mp4)$/.exec(u.pathname);
    if (f && fs.existsSync(path.join(OUTPUT_DIR, f[1]))) return sendFile(res, path.join(OUTPUT_DIR, f[1]), { ...cors, 'Content-Type': 'video/mp4' });
    return respond(res, 404, { error: 'Không có' }, cors);
  }
}
