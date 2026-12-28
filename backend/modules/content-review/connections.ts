// Điều kiện được phép gọi từng AI: xác nhận của chủ kênh và cài đặt tính phí đọc được trên máy.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getDb, saveDb } from "../../infrastructure/store.js";
import { agyPath } from "../social/public-api.js";
import type { Confirmations } from "../../../shared/content-review.js";

export interface Gate { ready: boolean; problem: string }
export const gate = (problem: string): Gate => ({ ready: !problem, problem });
/** Lượt chưa được gửi đi (thiếu điều kiện): không tính vào giới hạn. */
export class NotSentError extends Error {}

/** Những điều app không tự đọc được từ tài khoản: chủ kênh xác nhận một lần, rút lại được. */
export function confirmations(): Confirmations {
  const saved = getDb().settings.contentReview ?? {};
  return { codexNoCredit: saved.codexNoCredit === true, claudeNoUsageCredits: saved.claudeNoUsageCredits === true, agyNoCredits: saved.agyNoCredits === true };
}

export function setConfirmations(patch: Partial<Confirmations>): Confirmations {
  getDb().settings.contentReview = { ...confirmations(), ...patch };
  saveDb();
  return confirmations();
}

const AGY_SETTINGS = () => path.join(os.homedir(), ".gemini", "antigravity-cli", "settings.json");

export function agyStatus({ file = AGY_SETTINGS(), env = process.env }: { file?: string; env?: NodeJS.ProcessEnv } = {}): Gate {
  if (!agyPath(env)) return gate("chưa cài Antigravity CLI (agy)");
  let settings: Record<string, unknown>;
  try { settings = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch { return gate("không đọc được cài đặt Antigravity nên chưa chắc đã tắt AI credits"); }
  if (settings.useG1Credits === true) return gate("Antigravity đang bật useG1Credits (dùng AI credits)");
  // Đặt `modelProvider` là agy gọi thẳng API bằng khóa, tính tiền theo lượt.
  if (settings.modelProvider) return gate("Antigravity đang đặt modelProvider (gọi bằng khóa API, có tính phí). Bỏ dòng đó trong settings.json rồi thử lại.");
  if (settings.useG1Credits === false || confirmations().agyNoCredits) return gate("");
  return gate("cần chủ kênh xác nhận đã tắt Use AI Credits của Antigravity");
}
