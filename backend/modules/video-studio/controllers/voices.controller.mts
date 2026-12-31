import { Controller, Delete, Get, Post, UseFilters } from '@nestjs/common';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sendFile } from '../../../infrastructure/send-file.js';
import { readJsonBody } from '../create-helpers.mjs';
import { ErrorsFilter, VideoRoute, type VideoRequestContext } from '../gateway.mjs';
import { respond } from '../service.mjs';
import { checkClone, cloneVoice, deleteVoice, previewFile, previewVoice, restoreVoice, setDefaultVoice, voiceLibrary, warmSamples } from '../voices.mjs';

const MAX_RECORDING_BYTES = 30 * 1024 * 1024;
const JSON_LIMIT = 4096;

/** Chỉ trang trên máy được dùng; lỗi trả câu nói rõ nguyên nhân. */
async function answer({ res, cors, fromOwnPage }: VideoRequestContext, action: () => unknown) {
  if (!fromOwnPage) return respond(res, 403, { error: 'Mở Video Studio trên máy để dùng giọng đọc' }, cors);
  try {
    return respond(res, 200, (await action()) ?? { ok: true }, cors);
  } catch (e: any) {
    return respond(res, e?.status || 500, { error: e instanceof Error ? e.message : 'Giọng đọc lỗi' }, cors);
  }
}

/** Nhận hết tệp rồi mới từ chối: đóng sớm thì trình duyệt có lúc chỉ báo mất kết nối. */
async function receive(req: any): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_RECORDING_BYTES) chunks.push(chunk);
  }
  if (size > MAX_RECORDING_BYTES) throw Object.assign(new Error('Tệp ghi âm quá 30MB'), { status: 413 });
  return Buffer.concat(chunks);
}

/** Video Studio — Giọng đọc: nghe thử, clone, mặc định. */
@Controller('video-studio')
@UseFilters(ErrorsFilter)
export class VideoVoicesController {
  @Get('voices')
  @VideoRoute()
  list(ctx: VideoRequestContext) {
    return answer(ctx, () => {
      void warmSamples();
      return voiceLibrary();
    });
  }

  @Post('voices/preview')
  @VideoRoute()
  preview(ctx: VideoRequestContext) {
    return answer(ctx, async () => ({ url: `/voices/preview/${await previewVoice(await readJsonBody(ctx.req, JSON_LIMIT))}.wav` }));
  }

  @Get('voices/preview/:file')
  @VideoRoute()
  previewAudio({ res, cors, u }: VideoRequestContext) {
    const match = /^\/voices\/preview\/([0-9a-f]{40})\.wav$/.exec(u.pathname);
    if (!match) return respond(res, 404, { error: 'Không có' }, cors);
    return sendFile(res, previewFile(match[1]), { ...cors, 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
  }

  @Post('voices/clone')
  @VideoRoute()
  clone(ctx: VideoRequestContext) {
    return answer(ctx, async () => {
      const recording = await receive(ctx.req);
      const q = ctx.u.searchParams;
      const voice = checkClone({ name: q.get('name'), gender: q.get('gender'), region: q.get('region'), rights: q.get('rights') === '1' });
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-voice-up-'));
      try {
        const upload = path.join(dir, 'upload');
        fs.writeFileSync(upload, recording);
        await cloneVoice(voice, upload);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
      }
      return { ok: true, name: voice.name };
    });
  }

  @Post('voices/restore')
  @VideoRoute()
  restore(ctx: VideoRequestContext) {
    return answer(ctx, async () => restoreVoice((await readJsonBody(ctx.req, JSON_LIMIT))?.name));
  }

  @Post('voices/default')
  @VideoRoute()
  setDefault(ctx: VideoRequestContext) {
    return answer(ctx, async () => setDefaultVoice((await readJsonBody(ctx.req, JSON_LIMIT))?.name));
  }

  @Delete('voices/:name')
  @VideoRoute()
  remove(ctx: VideoRequestContext) {
    return answer(ctx, () => deleteVoice(decodeURIComponent(ctx.u.pathname.slice('/voices/'.length))));
  }
}
