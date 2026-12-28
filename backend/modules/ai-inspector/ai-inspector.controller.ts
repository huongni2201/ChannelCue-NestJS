// API /api/ai-inspector (Phase 1–2). Kiểu trả về theo shared/ai-inspector.ts.
import type { IncomingMessage } from 'node:http';
import { BadRequestException, Controller, Delete, Get, NotFoundException, Param, Put, Query, Req, Res, UseFilters, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { effectiveLevel, getSettings, settingsSchema, storageStats, updateSettings } from '../../infrastructure/ai-trace/index.js';
import { ErrorBodyFilter, LocalOnlyGuard, parse, readJsonBody } from '../../infrastructure/local-api.js';
import * as store from './queries.js';

const optional = <T extends z.ZodType>(schema: T) => z.preprocess((v) => v === '' ? undefined : v, schema.optional());
const text = optional(z.string().max(200));
const time = optional(z.coerce.number().int().min(0));
const flag = optional(z.enum(['0', '1', 'true', 'false']).transform((v) => v === '1' || v === 'true'));
const filterSchema = z.object({
  botId: text, conversationId: text, provider: text, model: text, search: text,
  status: optional(z.enum(['running', 'completed', 'failed', 'interrupted'])),
  from: time, to: time, hasWarnings: flag, hasRetry: flag,
  page: optional(z.coerce.number().int().min(1).max(100_000)),
  pageSize: optional(z.coerce.number().int().min(1).max(100)),
});
const deleteSchema = z.object({ before: z.coerce.number().int().positive(), confirm: z.literal('1') });

/** Mã do ứng dụng sinh; dạng khác coi như không tồn tại. */
function checkId(value: string) {
  if (!/^[a-z]+_[0-9a-f]{16}$/.test(value)) throw new NotFoundException('Không tìm thấy');
  return value;
}
const found = <T>(value: T | null): T => {
  if (value === null) throw new NotFoundException('Không tìm thấy');
  return value;
};

@Controller('api/ai-inspector')
@UseGuards(LocalOnlyGuard)
@UseFilters(ErrorBodyFilter)
export class AiInspectorController {
  @Get('settings')
  async settings() {
    return { settings: getSettings(), ...await storageStats() };
  }

  @Put('settings')
  async saveSettings(@Req() request: IncomingMessage) {
    const patch = parse(settingsSchema, await readJsonBody(request, 16_384));
    return { settings: await updateSettings(patch), ...await storageStats() };
  }

  @Get('traces')
  traces(@Query() query: unknown) {
    const filter = parse(filterSchema, query);
    return store.listTraces({ ...filter, page: filter.page ?? 1, pageSize: filter.pageSize ?? 20 });
  }

  @Delete('traces')
  async deleteBefore(@Query() query: unknown) {
    const result = deleteSchema.safeParse(query);
    if (!result.success) throw new BadRequestException('Cần before=<mốc thời gian ms> và confirm=1');
    return { deleted: await store.deleteTracesBefore(result.data.before) };
  }

  @Get('stats')
  stats(@Query() query: unknown) {
    return store.traceStats(parse(filterSchema, query));
  }

  @Get('facets')
  facets() {
    return store.facets();
  }

  @Get('messages/:messageId/traces')
  async messageTraces(@Param('messageId') messageId: string, @Query('conversationId') conversationId?: string) {
    const id = parse(z.coerce.number().int().positive(), messageId);
    return { items: await store.messageTraces(id, parse(text, conversationId)), captureLevel: effectiveLevel() };
  }

  @Get('traces/:id')
  async trace(@Param('id') id: string) {
    return found(await store.traceDetail(checkId(id)));
  }

  @Get('traces/:id/calls')
  async calls(@Param('id') id: string) {
    return { items: found(await store.traceDetail(checkId(id))).calls };
  }

  @Get('traces/:id/export')
  async export(@Param('id') id: string, @Res() response: Response) {
    const trace = found(await store.traceDetail(checkId(id)));
    const calls = await Promise.all(trace.calls.map((call) => store.callDetail(call.id)));
    response.setHeader('Content-Disposition', `attachment; filename="ai-trace-${trace.id}.json"`);
    response.json({ exportedAt: Date.now(), trace, calls });
  }

  @Delete('traces/:id')
  async remove(@Param('id') id: string) {
    if (!await store.deleteTrace(checkId(id))) throw new NotFoundException('Không tìm thấy');
    return { ok: true };
  }

  @Get('calls/:callId')
  async call(@Param('callId') callId: string) {
    return found(await store.callDetail(checkId(callId)));
  }

  @Get('calls/:callId/segments')
  async segments(@Param('callId') callId: string) {
    if (!await store.callExists(checkId(callId))) throw new NotFoundException('Không tìm thấy');
    return { items: await store.callSegments(callId) };
  }

  @Get('calls/:callId/request')
  async request(@Param('callId') callId: string) {
    const call = found(await store.callDetail(checkId(callId)));
    return { request: call.request, parameters: call.parameters, captureBoundary: call.captureBoundary };
  }

  @Get('calls/:callId/response')
  async response(@Param('callId') callId: string) {
    const call = found(await store.callDetail(checkId(callId)));
    const trace = found(await store.traceDetail(call.traceId));
    return { response: call.response, postProcessed: trace.postProcessed, finalMessage: trace.finalMessage };
  }
}
