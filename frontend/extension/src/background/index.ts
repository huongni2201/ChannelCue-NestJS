/**
 * ChannelCue — background service worker.
 * Cầu nối giữa popup/content script và dashboard local (mặc định 127.0.0.1:8788).
 */
import { missingRequired, PLATFORMS, platformFromUrl } from "../platforms/registry.ts";
import { AUTO_SCAN_ALARM, runAutoScan, syncAutoScanAlarm } from "../tasks/auto-scan.ts";
import { pollBridge } from "../tasks/bridge.ts";
import { capStatus } from "../tasks/caps.ts";
import { ensureMessengerTab, findMessengerTab } from "../tasks/messenger.ts";
import { bumpPost, harvestGroups, scanComments, scanFeed } from "../tasks/scan.ts";
import { activeTab, sendToTab } from "../tasks/tabs.ts";
import { createExtLogger } from "../shared/logger.ts";
import { api, checkDashboard } from "./server-api.ts";
import { getSettings, setSettings } from "./settings.ts";
import { cookiesFor, syncPlatform } from "./sync.ts";

const log = createExtLogger("bg");

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    try {
      switch (msg.type) {
        case "PING":
          return sendResponse({ ok: true, version: chrome.runtime.getManifest().version });
        case "GET_CONTEXT": {
          const tab = await activeTab();
          const platform = tab ? platformFromUrl(tab.url) : null;
          let info = null;
          let cookies = null;
          let missing = [];
          if (platform) {
            cookies = await cookiesFor(platform);
            missing = missingRequired(platform, cookies);
            info = {
              platform,
              label: PLATFORMS[platform].label,
              loginUrl: PLATFORMS[platform].loginUrl,
              tabsUrl: tab.url,
              title: tab.title,
              cookieCount: Object.keys(cookies).length,
              missing,
              loggedIn: missing.length === 0 && Object.keys(cookies).length > 0,
            };
          }
          return sendResponse({ ok: true, platform, info, settings: await getSettings() });
        }
        case "SYNC": {
          const result = await syncPlatform(msg.platform, { label: msg.label, mode: msg.mode, accountId: msg.accountId });
          return sendResponse({ ok: true, result });
        }
        case "SYNC_ALL": {
          const out = [];
          for (const platform of Object.keys(PLATFORMS)) {
            try {
              out.push(await syncPlatform(platform, { label: msg.label }));
            } catch (err) {
              out.push({ platform, error: (err instanceof Error ? err.message : String(err)) });
            }
          }
          return sendResponse({ ok: true, results: out });
        }
        case "PING_DASHBOARD": {
          const info = await checkDashboard();
          return sendResponse({ ok: true, info, settings: await getSettings() });
        }
        case "DASHBOARD_STATE": {
          const st = await api("GET", "/api/state");
          return sendResponse({ ok: true, state: st });
        }
        case "SAVE_SETTINGS": {
          return sendResponse({ ok: true, settings: await setSettings(msg.patch || {}) });
        }
        case "OPEN_DASHBOARD": {
          const { serverUrl } = await getSettings();
          await chrome.tabs.create({ url: serverUrl });
          return sendResponse({ ok: true });
        }
        case "START_RECORD":
        case "STOP_RECORD":
        case "GET_RECORDS":
        case "CLEAR_RECORDS":
        case "RUN_FETCH":
        case "PAGE_INFO": {
          const tab = await activeTab();
          if (!tab) throw new Error("không có tab đang hoạt động");
          const reply = await sendToTab(tab.id, msg);
          return sendResponse(reply);
        }
        case "POLL_BRIDGE": {
          const done = await pollBridge({ max: Number(msg.max || 5) });
          return sendResponse({ ok: true, done });
        }
        case "SAVE_CUSTOM_OP": {
          const saved = await api("POST", "/api/custom-ops", msg.op);
          return sendResponse({ ok: true, saved });
        }

        /* ------------------------- Săn khách (Lead Radar) ------------------------ */
        case "SCAN_DETECT": {
          const tab = msg.tabId ? await chrome.tabs.get(msg.tabId) : await activeTab();
          if (!tab) throw new Error("không có tab đang hoạt động");
          const reply = await sendToTab(tab.id, { type: "SCAN_DETECT", options: msg.options || {} }, "scan.js");
          return sendResponse(reply);
        }
        case "SCAN_RELAY": {
          const tab = msg.tabId ? await chrome.tabs.get(msg.tabId) : await activeTab();
          if (!tab) throw new Error("không có tab đang hoạt động");
          const reply = await sendToTab(tab.id, { type: "SCAN_RELAY" }, "scan.js");
          return sendResponse(reply);
        }
        case "DM_STATUS": {
          const tab = await findMessengerTab(null).catch(() => null);
          if (!tab) return sendResponse({ ok: true, result: { messenger: false, composer: false } });
          const reply = await sendToTab(tab.id, { type: "DM_STATUS" }, "scan.js");
          return sendResponse(reply);
        }
        case "SEND_DM": {
          // Chăm khách: gửi tin riêng. Tự mở đúng hội thoại nếu chưa mở.
          const text = String(msg.text || "").trim();
          if (!text) return sendResponse({ ok: false, error: "nội dung tin nhắn trống" });
          const tab = await ensureMessengerTab(msg);
          const reply = await sendToTab(tab.id, { type: "SEND_DM", text }, "scan.js");
          return sendResponse({ ...(reply || { ok: false, error: "không có phản hồi" }), tabId: tab.id });
        }
        case "SCAN_FEED": {
          const { serverUrl } = await getSettings();
          const result = await scanFeed({ serverUrl, ...(msg.options || {}) });
          return sendResponse({ ok: true, result });
        }
        case "SCAN_COMMENTS_NOW": {
          const { serverUrl } = await getSettings();
          const result = await scanComments({ serverUrl, ...(msg.options || {}) });
          return sendResponse({ ok: true, result });
        }
        case "SCAN_GROUPS_NOW": {
          const result = await harvestGroups(msg.options || {});
          return sendResponse({ ok: true, result });
        }
        case "SCAN_BUMP_NOW": {
          const result = await bumpPost(msg.options || {});
          return sendResponse({ ok: true, result });
        }
        case "CAP_STATUS":
          return sendResponse({ ok: true, caps: await capStatus() });
        case "CAP_RESET": {
          await chrome.storage.local.remove("caps");
          return sendResponse({ ok: true, caps: await capStatus() });
        }
        case "AUTO_SCAN_SET": {
          const settings = await setSettings({ autoScan: { ...(await getSettings()).autoScan, ...msg.patch } });
          await syncAutoScanAlarm(settings);
          return sendResponse({ ok: true, autoScan: settings.autoScan });
        }
        case "AUTO_SCAN_RUN": {
          const settings = await getSettings();
          const done = await runAutoScan(settings);
          return sendResponse({ ok: true, result: done });
        }
        default:
          return sendResponse({ ok: false, error: `unknown message: ${msg.type}` });
      }
    } catch (err) {
      log.error(`onMessage(${msg?.type}) failed`, err);
      sendResponse({ ok: false, error: (err instanceof Error ? err.message : String(err)) });
    }
  })();
  return true; // async response
});

chrome.runtime.onInstalled.addListener(() => {
  log.info("Extension installed/updated, registering alarms");
  chrome.alarms.create("ping-dashboard", { periodInMinutes: 5 });
  chrome.alarms.create("bridge-poll", { periodInMinutes: 0.5 });
  syncAutoScanAlarm().catch((e) => log.warn("syncAutoScanAlarm failed", e));
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === AUTO_SCAN_ALARM) {
    await runAutoScan().catch((e) => log.warn("runAutoScan failed", e));
    return;
  }
  if (alarm.name === "bridge-poll") {
    await pollBridge().catch((e) => log.warn("pollBridge failed", e));
    return;
  }
  if (alarm.name !== "ping-dashboard") return;
  try {
    await checkDashboard();
    await chrome.action.setBadgeText({ text: "" });
  } catch (e) {
    log.warn("ping-dashboard failed", e);
    await chrome.action.setBadgeText({ text: "!" });
    await chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
  }
});