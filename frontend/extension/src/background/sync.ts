import { missingRequired, PLATFORMS } from "../platforms/registry.ts";
import { api } from "./server-api.ts";
import { setSettings } from "./settings.ts";

export async function cookiesFor(platform: string) {
  const p = PLATFORMS[platform];
  const cookies = await chrome.cookies.getAll({ domain: p.cookieDomain });
  const map: Record<string, string> = {};
  for (const c of cookies) {
    if (!c.name) continue;
    // Prefer the cookie closest to the root domain when duplicates exist.
    if (map[c.name] !== undefined && c.domain !== p.cookieDomain) continue;
    map[c.name] = c.value;
  }
  return map;
}

export async function syncPlatform(platform: string, { label, mode = "create", accountId }: any = {}) {
  const cookies = await cookiesFor(platform);
  if (!Object.keys(cookies).length) {
    throw new Error(`Chưa có cookie ${PLATFORMS[platform].label}. Hãy đăng nhập trước.`);
  }
  const missing = missingRequired(platform, cookies);
  const result = await api("POST", "/api/extension/sync", {
    platform,
    label,
    cookies,
    userAgent: navigator.userAgent,
    mode,
    accountId,
  });
  await setSettings({ lastSyncAt: new Date().toISOString() });
  return { ...result, missing, cookieCount: Object.keys(cookies).length, platform };
}
