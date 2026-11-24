import { chatgpt } from "./chatgpt.ts";
import { facebook } from "./facebook.ts";
import { gemini } from "./gemini.ts";
import { muse } from "./muse.ts";
import { tiktok } from "./tiktok.ts";
import type { Platform } from "./types.ts";
import { zalo } from "./zalo.ts";

export type { Platform };

// Thêm nền tảng = thêm một file cùng thư mục + một dòng ở đây + host_permissions trong manifest.
export const PLATFORMS: Record<string, Platform> = Object.fromEntries(
  [facebook, tiktok, zalo, chatgpt, gemini, muse].map((p) => [p.key, p]),
);

export function urlMatchesPlatform(url: string | undefined, p: Platform): boolean {
  try {
    const host = new URL(url || "").hostname.replace(/^www\./, "");
    return p.hosts.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

export function platformFromUrl(url: string | undefined): string | null {
  for (const [key, p] of Object.entries(PLATFORMS)) if (urlMatchesPlatform(url, p)) return key;
  return null;
}

/** Cookie bắt buộc còn thiếu; "x" khớp cả "x.0", "x.1" (ChatGPT tách cookie phiên). */
export function missingRequired(platform: string, cookies: Record<string, string>): string[] {
  const names = Object.keys(cookies);
  return PLATFORMS[platform].required.filter((r) => !names.some((n) => n === r || n.startsWith(`${r}.`)));
}
