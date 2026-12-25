// Cài đặt Inspector: một hàng JSON trong SQLite, đệm trong bộ nhớ.
import { z } from 'zod';
import { DEFAULT_INSPECTOR_SETTINGS, type CaptureLevel, type InspectorSettings } from '../../../shared/ai-inspector.js';
import { query } from '../db.js';
import { createLogger, errorMeta } from '../logger.js';

const log = createLogger('ai-trace');
const int = (min: number, max: number) => z.number().int().min(min).max(max);

export const settingsSchema = z.strictObject({
  captureLevel: z.enum(['off', 'metadata', 'redacted']),
  retentionDays: int(1, 365),
  maxPayloadKB: int(1, 1024),
  maxTraceKB: int(8, 8192),
  maxTotalMB: int(1, 4096),
  cleanupMinutes: int(1, 1440),
  sampleRate: z.number().min(0).max(1),
  liveTestEnabled: z.boolean(),
  tokenBudget: int(0, 10_000_000),
  externalStaleMinutes: int(0, 525_600),
}).partial();

export type SettingsPatch = z.infer<typeof settingsSchema>;

let current: InspectorSettings = { ...DEFAULT_INSPECTOR_SETTINGS };
let loaded = false;

export const getSettings = (): InspectorSettings => ({ ...current });

/** 'off' khi chưa khởi động (chưa biết lựa chọn của người dùng) hoặc bị tắt bằng AI_INSPECTOR=off. */
export function effectiveLevel(): CaptureLevel {
  if (!loaded || String(process.env.AI_INSPECTOR || '').toLowerCase() === 'off') return 'off';
  return current.captureLevel;
}

export async function loadSettings() {
  const row = (await query<{ data: string }>('SELECT data FROM ai_inspector_settings WHERE id = 1')).rows[0];
  const stored = row ? settingsSchema.safeParse(JSON.parse(row.data)) : null;
  // Cài đặt đã lưu mà hỏng thì tắt thu thập, không quay về mặc định.
  if (stored && !stored.success) log.warn('Cài đặt AI Inspector không hợp lệ, tạm tắt thu thập');
  current = stored && !stored.success ? { ...DEFAULT_INSPECTOR_SETTINGS, captureLevel: 'off' } : { ...DEFAULT_INSPECTOR_SETTINGS, ...stored?.data };
  loaded = true;
}

export async function saveSettings(patch: SettingsPatch): Promise<InspectorSettings> {
  // Chưa nạp mà lưu thì bản vá sẽ đè lên mặc định, mất lựa chọn cũ của người dùng.
  if (!loaded) await loadSettings();
  const next = { ...current, ...settingsSchema.parse(patch) };
  await query('INSERT INTO ai_inspector_settings(id, data) VALUES(1, $1) ON CONFLICT(id) DO UPDATE SET data = excluded.data', [JSON.stringify(next)]);
  current = next;
  loaded = true;
  return getSettings();
}

export function unloadSettings() {
  loaded = false;
  current = { ...DEFAULT_INSPECTOR_SETTINGS };
}

export const warnInspector = (message: string, error: unknown) => { log.warn(message, errorMeta(error)); };
