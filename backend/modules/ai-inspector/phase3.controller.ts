// API Phase 3: xem trước, phiên bản prompt, playground, regression, gợi ý. Cùng lớp chặn "chỉ máy này".
import type { IncomingMessage } from 'node:http';
import { Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Req, UseFilters, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ErrorBodyFilter, LocalOnlyGuard, parse, readJsonBody } from '../../infrastructure/local-api.js';
import { draftSchema, newDraft, runDraft } from './playground.js';
import * as versions from './prompt-versions.js';
import * as regression from './regression.js';
import * as store from './queries.js';
import { suggestions } from './suggestions.js';

const MAX_BODY = 256 * 1024;
const scope = z.string().min(1).max(100);
const mode = z.enum(['preview', 'mock', 'live']);
const content = z.string().max(8000);
const summary = z.string().max(500).default('');
const sha = z.string().regex(/^[0-9a-f]{64}$/);
const body = async <T>(schema: z.ZodType<T>, request: IncomingMessage) => parse(schema, await readJsonBody(request, MAX_BODY));

@Controller('api/ai-inspector')
@UseGuards(LocalOnlyGuard)
@UseFilters(ErrorBodyFilter)
export class Phase3Controller {
  @Post('preview') @HttpCode(200)
  async preview(@Req() request: IncomingMessage) {
    const input = await body(z.object({ scope, draft: draftSchema.optional() }), request);
    return runDraft({ ...input.draft, scope: input.scope }, 'preview');
  }

  @Get('playground/draft')
  draft(@Query() query: unknown) {
    return newDraft(parse(z.object({ scope: scope.optional(), traceId: z.string().max(40).optional() }), query));
  }

  @Post('playground/run') @HttpCode(200)
  async runPlayground(@Req() request: IncomingMessage) {
    const input = await body(z.object({ draft: draftSchema.required({ scope: true }), mode, mockResponse: content.nullable().optional(), confirmLive: z.boolean().optional() }), request);
    return runDraft(input.draft, input.mode, input);
  }

  @Get('scopes')
  async scopes() {
    return { items: await versions.listScopes() };
  }

  @Get('scopes/:scope/versions')
  async listVersions(@Param('scope') id: string) {
    return { items: await versions.listVersions(id) };
  }

  @Post('scopes/:scope/versions')
  async createVersion(@Param('scope') id: string, @Req() request: IncomingMessage) {
    return versions.createDraft(id, await body(z.object({ content, changeSummary: summary, parentVersionId: z.string().max(40).optional() }), request));
  }

  @Put('versions/:id')
  async updateVersion(@Param('id') id: string, @Req() request: IncomingMessage) {
    return versions.updateDraft(id, await body(z.object({ content, changeSummary: summary, expectedFingerprint: sha }), request));
  }

  @Delete('versions/:id')
  async deleteVersion(@Param('id') id: string) {
    await versions.deleteDraft(id);
    return { ok: true };
  }

  @Post('versions/:id/publish') @HttpCode(200)
  async publish(@Param('id') id: string, @Req() request: IncomingMessage) {
    const input = await body(z.object({ expectedLiveFingerprint: sha, expectedFingerprint: sha }), request);
    return versions.publish(id, input.expectedLiveFingerprint, input.expectedFingerprint);
  }

  @Post('versions/:id/restore') @HttpCode(200)
  async restore(@Param('id') id: string, @Req() request: IncomingMessage) {
    return versions.restore(id, (await body(z.object({ expectedLiveFingerprint: sha }), request)).expectedLiveFingerprint);
  }

  @Get('tests')
  async tests() {
    return { items: await regression.listCases() };
  }

  @Post('tests')
  async createTest(@Req() request: IncomingMessage) {
    return regression.createCase(regression.sanitizeCase(await body(regression.testSchema, request)));
  }

  @Post('tests/seed') @HttpCode(200)
  async seed() {
    return { added: await regression.seed() };
  }

  @Post('tests/run') @HttpCode(200)
  async runTests(@Req() request: IncomingMessage) {
    return regression.run(await body(z.object({ scope, caseIds: z.array(z.string().max(40)).max(500).optional(), versionId: z.string().max(40).nullable().optional(), mode, confirmLive: z.boolean().optional() }), request));
  }

  @Get('tests/runs')
  async runs() {
    return { items: await regression.listRuns() };
  }

  @Put('tests/:id')
  async updateTest(@Param('id') id: string, @Req() request: IncomingMessage) {
    return regression.updateCase(id, regression.sanitizeCase(await body(regression.testSchema, request)));
  }

  @Delete('tests/:id')
  async deleteTest(@Param('id') id: string) {
    await regression.deleteCase(id);
    return { ok: true };
  }

  @Get('traces/:id/suggestions')
  async suggest(@Param('id') id: string) {
    const trace = await store.traceDetail(id);
    if (!trace) throw new NotFoundException('Không tìm thấy');
    return { items: await suggestions(trace) };
  }
}
