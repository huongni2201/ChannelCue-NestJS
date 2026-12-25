// Token và chi phí của một lần gọi. Không có dữ liệu thì null, không bao giờ điền 0.
import type { UsageSource } from '../../../shared/ai-inspector.js';
import { parseUsageRates, type UsageRate } from '../ai-usage.js';
import { getDb } from '../store.js';
import type { CallBuffer } from './types.js';

// shortcut: ~3 ký tự một token cho tiếng Việt; thay bằng tokenizer của nhà cung cấp nếu cần số chính xác.
export const estimateTokens = (text: string): number | null => text ? Math.ceil(text.length / 3) : null;

export interface Usage {
  inputTokens: number | null;
  outputTokens: number | null;
  cachedTokens: number | null;
  totalTokens: number | null;
  usageSource: UsageSource;
}

const count = (n: unknown): number | null => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
export const addKnown = (values: (number | null)[]): number | null => {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

export function callUsage(call: CallBuffer): Usage {
  const given = { in: count(call.usage?.inputTokens), out: count(call.usage?.outputTokens), cached: count(call.usage?.cachedTokens), total: count(call.usage?.totalTokens) };
  if (given.in !== null || given.out !== null || given.total !== null) {
    return {
      inputTokens: given.in, outputTokens: given.out, cachedTokens: given.cached,
      totalTokens: given.total ?? (given.in !== null && given.out !== null ? given.in + given.out : null),
      usageSource: 'provider',
    };
  }
  const sent = call.segments.filter((s) => s.included);
  const input = sent.length ? addKnown(sent.map((s) => s.tokenCount))
    : call.request === null || call.request === undefined ? null
      : estimateTokens(typeof call.request === 'string' ? call.request : JSON.stringify(call.request));
  const output = estimateTokens(call.response?.parsed ?? '');
  return {
    inputTokens: input, outputTokens: output, cachedTokens: given.cached,
    totalTokens: input !== null && output !== null ? input + output : null,
    usageSource: input === null && output === null ? 'unknown' : 'estimated',
  };
}

export function userRates(): UsageRate[] {
  try { return parseUsageRates(getDb().settings.aiUsageRates) ?? []; } catch { return []; }
}

/** VND theo đơn giá người dùng đặt: 'tokens' = mỗi 1000 token tổng, 'api_calls' = mỗi lần gọi. */
export function callCost(rates: UsageRate[], provider: string, model: string, totalTokens: number | null): number | null {
  const rate = rates.find((r) => r.provider === provider && r.model === model);
  if (rate?.unit === 'api_calls') return rate.vnd;
  if (rate?.unit === 'tokens' && totalTokens !== null) return totalTokens / 1000 * rate.vnd;
  return null;
}
