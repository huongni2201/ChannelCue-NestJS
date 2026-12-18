import { getSettings } from "../background/settings.ts";
import { findScanTab, scanFeed } from "./scan.ts";

export const AUTO_SCAN_ALARM = "auto-scan";

export async function syncAutoScanAlarm(settings?: any) {
  const conf = settings?.autoScan || (await getSettings()).autoScan;
  await chrome.alarms.clear(AUTO_SCAN_ALARM);
  if (!conf?.enabled) return { scheduled: false };
  const period = Math.max(15, Number(conf.everyMinutes) || 30);
  await chrome.alarms.create(AUTO_SCAN_ALARM, { periodInMinutes: period, delayInMinutes: 1 });
  return { scheduled: true, periodInMinutes: period };
}

/**
 * Chạy một vòng quét tự động qua danh sách nhóm đã cấu hình.
 * Chỉ quét khi có tab Facebook mở; không tự mở tab mới để tránh bất ngờ.
 */
export async function runAutoScan(providedSettings?: any) {
  const settings = providedSettings || (await getSettings());
  const conf = settings.autoScan || {};
  if (!conf.enabled) return { skipped: "auto scan đang tắt" };
  const tab = await findScanTab({ preferActive: false });
  if (!tab) return { skipped: "không có tab Facebook nào mở" };

  const serverUrl = settings.serverUrl;
  const groups = (conf.groups || []).filter(Boolean);
  if (!groups.length) return { skipped: "chưa cấu hình nhóm nào để quét" };

  const out = [];
  for (const groupId of groups) {
    try {
      const res = await scanFeed({
        serverUrl,
        groupId,
        keywords: conf.keywords || [],
        maxPosts: conf.maxPosts || 30,
        scrollRounds: conf.scrollRounds || 3,
        requirePhone: !!conf.requirePhone,
        tabId: tab.id,
      });
      out.push({ groupId, ok: res.ok, error: res.error, scanned: res.scanned, newLeads: res.pushed?.created ?? null });
      if ((res.pushed?.created || 0) > 0) {
        chrome.notifications?.create({
          type: "basic",
          iconUrl: "icons/icon128.png",
          title: "Săn khách",
          message: `Nhóm ${groupId}: +${res.pushed.created} khách mới`,
        });
      }
    } catch (err) {
      out.push({ groupId, ok: false, error: (err instanceof Error ? err.message : String(err)) });
      if (/hạn mức/.test((err instanceof Error ? err.message : String(err)))) break; // chạm trần thì dừng cả vòng
    }
  }
  await chrome.storage.local.set({ lastAutoScanAt: new Date().toISOString(), lastAutoScan: out });
  return { ranAt: new Date().toISOString(), results: out };
}
