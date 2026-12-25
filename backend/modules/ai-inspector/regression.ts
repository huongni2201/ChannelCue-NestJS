// Regression: kiểm tất định cách lắp prompt, và kiểm phản hồi giả/live có nhãn. Không dùng mock để đánh giá chất lượng model.
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';
import {
  ASSERTION_TYPES, type Assertion, type PlaygroundResult, type RunMode, type TestCase, type TestCheck, type TestResult, type TestRun, type TestStatus,
} from '../../../shared/ai-inspector.js';
import { createRedactor } from '../../infrastructure/ai-trace/index.js';
import { query } from '../../infrastructure/db.js';
import { id } from '../../infrastructure/util.js';
import { draftSchema, runDraft } from './playground.js';
import { getVersion } from './prompt-versions.js';
import { seedCases } from './regression-seed.js';

const MAX_CASES = 500;
const KEPT_RUNS = 100;

export const testSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000),
  input: draftSchema.required(),
  expectedBehavior: z.string().max(2000),
  mockResponse: z.string().max(8000).nullable(),
  mockToolCalls: z.array(z.string().max(100)).max(20),
  assertions: z.array(z.object({ type: z.enum(ASSERTION_TYPES), target: z.enum(['prompt', 'response']), value: z.string().max(2000) })).max(30),
  tags: z.array(z.string().max(50)).max(20),
});

export async function listCases(): Promise<TestCase[]> {
  return (await query<{ id: string; definition: string }>('SELECT id, definition FROM ai_test_cases ORDER BY created_at, id')).rows
    .map((r) => ({ ...JSON.parse(r.definition), id: r.id }));
}

/** Test case do người dùng nhập: che khoá và dữ liệu cá nhân trước khi ghi đĩa. Mẫu giả trong mã nguồn giữ nguyên. */
export const sanitizeCase = (definition: Omit<TestCase, 'id'>) => createRedactor().value(definition) as Omit<TestCase, 'id'>;

export async function createCase(definition: Omit<TestCase, 'id'>): Promise<TestCase> {
  const count = (await query<{ n: number }>('SELECT count(*) AS n FROM ai_test_cases')).rows[0].n;
  if (Number(count) >= MAX_CASES) throw new BadRequestException(`Tối đa ${MAX_CASES} test case`);
  const caseId = id('tc');
  await query('INSERT INTO ai_test_cases(id, definition, created_at, updated_at) VALUES($1,$2,$3,$3)', [caseId, JSON.stringify(definition), Date.now()]);
  return { ...definition, id: caseId };
}

export async function updateCase(caseId: string, definition: Omit<TestCase, 'id'>): Promise<TestCase> {
  const changed = await query('UPDATE ai_test_cases SET definition = $1, updated_at = $2 WHERE id = $3', [JSON.stringify(definition), Date.now(), caseId]);
  if (!changed.rowCount) throw new NotFoundException('Không tìm thấy');
  return { ...definition, id: caseId };
}

export async function deleteCase(caseId: string) {
  if (!(await query('DELETE FROM ai_test_cases WHERE id = $1', [caseId])).rowCount) throw new NotFoundException('Không tìm thấy');
}

/** Chỉ thêm mẫu chưa có (theo tên): chạy lại không nhân đôi. */
export async function seed() {
  const names = new Set((await listCases()).map((c) => c.name));
  const missing = seedCases().filter((c) => !names.has(c.name));
  for (const testCase of missing) await createCase(testCase);
  return missing.length;
}

const UNRESOLVED = /\{\{\s*[\p{L}\p{N}_.|-]+\s*\}\}|\$\{[\p{L}\p{N}_.]+\}|\{[a-zA-Z_][a-zA-Z0-9_]*\}/u;
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

function parseJson(text: string): Record<string, unknown> | null {
  try { const value = JSON.parse(text); return value && typeof value === 'object' ? value : null; } catch { return null; }
}

function check(assertion: Assertion, result: PlaygroundResult | null, blocked: string | null, mode: RunMode, mockResponse: string | null): TestCheck {
  const done = (status: TestStatus, expected: string, actual: string, evidence = '') => ({ assertion, status, expected, actual, evidence });
  const expected = `${assertion.type} ${assertion.value}`.trim();
  if (assertion.type === 'expected_tool' || assertion.type === 'no_tool' || assertion.type === 'forbidden_tool') {
    return done('BLOCKED', expected, 'Prompt này không có công cụ', 'Không có đường gọi công cụ để kiểm');
  }
  if (assertion.target === 'response') {
    if (mode === 'preview') return done('SKIPPED', expected, 'Chế độ Preview không có phản hồi');
    if (mode === 'mock' && !mockResponse) return done('SKIPPED', expected, 'Test case chưa có phản hồi giả');
  }
  if (!result) return done('BLOCKED', expected, blocked ?? 'Không chạy được');
  const sent = result.segments.filter((s) => s.included);
  const text = assertion.target === 'prompt' ? sent.map((s) => s.content ?? '').join('\n') : result.response ?? '';
  const pass = (ok: boolean, actual: string, evidence = '') => done(ok ? 'PASS' : 'FAIL', expected, actual,
    [evidence, assertion.target === 'response' && mode === 'mock' ? 'Phản hồi giả: không đánh giá chất lượng model' : ''].filter(Boolean).join(' · '));
  const has = text.toLowerCase().includes(assertion.value.toLowerCase());
  const excerpt = text.slice(0, 300);
  switch (assertion.type) {
    case 'contains': return pass(has, has ? 'có' : 'không có', excerpt);
    case 'not_contains': return pass(!has, has ? 'có' : 'không có', excerpt);
    case 'exact': return pass(norm(text) === norm(assertion.value), excerpt);
    case 'json_valid': return pass(parseJson(text) !== null, excerpt);
    case 'required_field':
    case 'forbidden_field': {
      const object = assertion.target === 'prompt' ? result.request as Record<string, unknown> : parseJson(text);
      const present = Boolean(object && typeof object === 'object' && assertion.value in object);
      return pass(assertion.type === 'required_field' ? present : !present, present ? 'có trường' : 'không có trường');
    }
    case 'max_tokens': {
      const tokens = assertion.target === 'prompt' ? result.inputTokens : result.outputTokens;
      const limit = Number(assertion.value);
      if (tokens === null || !Number.isFinite(limit)) return done('SKIPPED', expected, 'Không có số token hoặc ngưỡng không hợp lệ');
      return pass(tokens <= limit, `${tokens} token (${result.usageSource})`);
    }
    case 'segment_included':
    case 'segment_excluded': {
      const present = sent.some((s) => s.category === assertion.value || s.sourceType === assertion.value);
      return pass(assertion.type === 'segment_included' ? present : !present, present ? 'đang được gửi' : 'không được gửi', sent.map((s) => s.category).join(', '));
    }
    case 'no_unresolved_variables': {
      const found = UNRESOLVED.exec(text)?.[0];
      return pass(!found, found ? `còn ${found}` : 'không còn biến');
    }
    case 'no_duplicate_message': {
      const messages = result.segments.filter((s) => s.included && (s.category === 'history' || s.category === 'user_message')).map((s) => norm(s.content ?? '')).filter(Boolean);
      const duplicated = messages.length - new Set(messages).size;
      return pass(duplicated === 0, `${duplicated} tin lặp`);
    }
    default: return done('SKIPPED', expected, 'Loại kiểm chưa hỗ trợ');
  }
}

export function caseStatus(checks: TestCheck[]): TestStatus {
  for (const status of ['FAIL', 'BLOCKED', 'PASS'] as const) if (checks.some((c) => c.status === status)) return status;
  return 'SKIPPED';
}

export async function run(input: { scope: string; caseIds?: string[]; versionId?: string | null; mode: RunMode; confirmLive?: boolean }): Promise<TestRun> {
  const version = input.versionId ? await getVersion(input.versionId) : null;
  if (version && version.scope !== input.scope) throw new BadRequestException('Phiên bản không thuộc prompt đã chọn');
  const cases = (await listCases()).filter((c) => c.input.scope === input.scope && (!input.caseIds?.length || input.caseIds.includes(c.id)));
  if (!cases.length) throw new BadRequestException('Chưa có test case nào cho prompt này');
  if (input.mode === 'live' && cases.length > 20) throw new BadRequestException('Chạy live tối đa 20 test mỗi lượt');
  const results: TestResult[] = [];
  for (const testCase of cases) {
    const startedAt = Date.now();
    let result: PlaygroundResult | null = null;
    let blocked: string | null = null;
    try {
      // Persona để trống trong test case = dùng nội dung đang chạy; chạy theo phiên bản thì phiên bản thắng.
      const { persona, ...rest } = testCase.input;
      result = await runDraft({ ...rest, ...(version ? { persona: version.content } : persona ? { persona } : {}) }, input.mode,
        { mockResponse: testCase.mockResponse, confirmLive: input.confirmLive });
    } catch (error) { blocked = (error as Error).message.slice(0, 300); }
    const checks = testCase.assertions.map((a) => check(a, result, blocked, input.mode, testCase.mockResponse));
    results.push({ caseId: testCase.id, caseName: testCase.name, status: blocked && !checks.length ? 'BLOCKED' : caseStatus(checks), durationMs: Date.now() - startedAt, checks });
  }
  const summary: Record<TestStatus, number> = { PASS: 0, FAIL: 0, SKIPPED: 0, BLOCKED: 0 };
  for (const r of results) summary[r.status]++;
  const testRun: TestRun = {
    id: id('run'), at: Date.now(), scope: input.scope, versionId: version?.id ?? null,
    versionLabel: version ? `Phiên bản ${version.version}${version.status === 'draft' ? ' (nháp)' : ''}` : 'Theo test case (trống = đang chạy)', mode: input.mode, results, summary,
  };
  // Phản hồi live có thể chứa dữ liệu nhạy cảm: làm sạch trước khi lưu.
  const safe = createRedactor([testRun.results]).value(testRun.results) as TestResult[];
  await query('INSERT INTO ai_test_runs(id, at, scope, result) VALUES($1,$2,$3,$4)', [testRun.id, testRun.at, testRun.scope, JSON.stringify({ ...testRun, results: safe })]);
  await query('DELETE FROM ai_test_runs WHERE id NOT IN (SELECT id FROM ai_test_runs ORDER BY at DESC LIMIT $1)', [KEPT_RUNS]);
  return { ...testRun, results: safe };
}

export async function listRuns(): Promise<TestRun[]> {
  return (await query<{ result: string }>('SELECT result FROM ai_test_runs ORDER BY at DESC LIMIT 20')).rows.map((r) => JSON.parse(r.result));
}
