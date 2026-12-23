import { chatgpt } from "./chatgpt.js";
import { gemini } from "./gemini.js";
import { muse } from "./muse.js";
import type { WebProvider } from "./settings.js";
import type { WebChatDriver } from "./types.js";

const DRIVERS: Record<WebProvider, WebChatDriver> = { chatgpt, gemini, muse };

/** Thêm nhà cung cấp mới = thêm một file driver và một dòng ở đây. */
export function driverFor(provider: WebProvider): WebChatDriver {
  const driver = DRIVERS[provider];
  if (!driver) throw new Error(`nhà cung cấp AI không hỗ trợ: ${provider}`);
  return driver;
}
