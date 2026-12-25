// Cửa duy nhất của hạ tầng AI trace. Module nghiệp vụ chỉ import từ đây.
import type { InspectorSettings } from '../../../shared/ai-inspector.js';
import { query } from '../db.js';
import { flushTraces } from './persist.js';
import { applyRetention, cleanupTraces, scheduleCleanup, stopCleanup } from './retention.js';
import { loadSettings, saveSettings, unloadSettings, warnInspector, type SettingsPatch } from './settings.js';

export {
  addExternal, addNote, addRetrieval, addTool, captureEnabled, linkMessage, recordCall, setMemory, setOutcome, span, withTrace,
} from './recorder.js';
export { droppedTraces, flushTraces } from './persist.js';
export { cleanupTraces, storageStats } from './retention.js';
export { effectiveLevel, getSettings, settingsSchema } from './settings.js';
export { fingerprint, insertVersion, promptOwner, promptOwners, registerPromptOwner, syncScope } from './versions.js';
export type { PromptOwner, PromptPreview, PromptRun } from './versions.js';
export { callCost, estimateTokens, userRates } from './usage.js';
export { diagnose } from './diagnostics.js';
export { createRedactor } from './redact.js';
export type { CallOutcome, CallSpec, CallUsage, SegmentInput, ToolInput, TraceMeta } from './types.js';

/** Nạp cài đặt, đánh dấu trace dở dang của lần chạy trước và hẹn dọn. Không ném lỗi: Inspector hỏng thì chỉ tắt. */
export async function startAiTrace() {
  try {
    await loadSettings();
    await query("UPDATE ai_traces SET status = 'interrupted' WHERE status = 'running'");
    await cleanupTraces();
    scheduleCleanup();
  } catch (error) {
    unloadSettings();
    warnInspector('Không khởi động được AI Inspector', error);
  }
}

export async function stopAiTrace() {
  stopCleanup();
  unloadSettings();
  try { await flushTraces(); } catch (error) { warnInspector('Không xả hết hàng đợi trace', error); }
}

/** Lưu cài đặt rồi áp ngay: thời gian lưu cho trace cũ, trần dung lượng và lịch dọn. */
export async function updateSettings(patch: SettingsPatch): Promise<InspectorSettings> {
  const saved = await saveSettings(patch);
  if (patch.retentionDays !== undefined) await applyRetention();
  scheduleCleanup();
  await cleanupTraces();
  return saved;
}
