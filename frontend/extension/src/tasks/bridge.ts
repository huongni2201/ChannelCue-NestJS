import { PLATFORMS, platformFromUrl, urlMatchesPlatform } from "../platforms/registry.ts";
import { api } from "../background/server-api.ts";
import { getSettings } from "../background/settings.ts";
import { ensureMessengerTab } from "./messenger.ts";
import { bumpPost, harvestGroups, scanComments, scanFeed } from "./scan.ts";
import { sendToTab, tabsForPlatform } from "./tabs.ts";

const TASK_PLATFORM_MATCH = (task: Record<string, any>) => platformFromUrl(task.request?.url || "");

/**
 * Pull queued "run in browser" tasks and execute them inside the matching tab.
 * Returns how many tasks were completed.
 */
// Việc dashboard giao: quét nhóm / bình luận / lấy nhóm / úp bài, chạy bằng phiên đang đăng nhập.
async function runScanTask(task: Record<string, any>) {
  let result;
  try {
    const { serverUrl } = await getSettings();
    const o = task.options || {};
    if (task.action === "feed") result = await scanFeed({ serverUrl, ...o });
    else if (task.action === "comments") result = await scanComments({ serverUrl, ...o });
    else if (task.action === "groups") result = await harvestGroups({ max: o.max });
    else if (task.action === "bump") result = await bumpPost({ url: o.url, message: o.message });
    else throw new Error("việc lạ: " + task.action);
    result = { ok: result?.ok !== false, ...result };
    delete result.tabId;
  } catch (err) {
    result = { ok: false, error: (err instanceof Error ? err.message : String(err)) };
  }
  await api("POST", "/api/bridge/result", { taskId: task.id, result }).catch(() => {});
}

export async function pollBridge({ max = 5 }: any = {}) {
  let done = 0;
  for (let i = 0; i < max; i++) {
    let task = null;
    try {
      // Việc gửi tin nhắn TỰ mở được tab Messenger nên không đòi tab sẵn có.
      const dm = await api("GET", "/api/bridge/next?kind=dm");
      task = dm.task;
      if (!task) task = (await api("GET", "/api/bridge/next?kind=scan")).task;
      if (!task) {
        const platform = await preferredBridgePlatform();
        if (!platform) break;
        const res = await api("GET", `/api/bridge/next?platform=${encodeURIComponent(platform)}`);
        task = res.task;
      }
    } catch {
      break;
    }
    if (!task) break;

    if (task.kind === "dm") {
      await runDmTask(task);
      done += 1;
      continue;
    }
    if (task.kind === "scan") {
      await runScanTask(task);
      done += 1;
      continue;
    }

    const platform = task.platform || TASK_PLATFORM_MATCH(task);
    const tabs = await tabsForPlatform(platform);
    if (!tabs.length) {
      await api("POST", "/api/bridge/result", {
        taskId: task.id,
        result: { ok: false, error: `Không tìm thấy tab ${PLATFORMS[platform]?.label || platform} đang mở. Mở tab đã đăng nhập rồi thử lại.` },
      });
      done += 1;
      continue;
    }
    try {
      const reply = await sendToTab(tabs[0].id, { type: "RUN_FETCH", request: task.request });
      await api("POST", "/api/bridge/result", {
        taskId: task.id,
        result: reply?.result || { ok: false, error: reply?.error || "content script không phản hồi" },
      });
      done += 1;
    } catch (err) {
      await api("POST", "/api/bridge/result", {
        taskId: task.id,
        result: { ok: false, error: `Không chạy được trong tab: ${(err instanceof Error ? err.message : String(err))}` },
      });
      done += 1;
    }
    await chrome.action.setBadgeText({ text: "▶" });
    setTimeout(() => chrome.action.setBadgeText({ text: "" }), 4000);
  }
  return done;
}

/**
 * Chạy một việc gửi tin nhắn: mở đúng hội thoại rồi nhờ scan.js gõ và gửi.
 * Kết quả luôn được báo về server kể cả khi lỗi, để server không treo tin ở
 * trạng thái "đang gửi".
 */
async function runDmTask(task: Record<string, any>) {
  const dm = task.dm || {};
  let result;
  try {
    if (!String(dm.text || "").trim()) throw new Error("thiếu nội dung tin nhắn");
    const tab = await ensureMessengerTab({ userId: dm.userId, threadId: dm.threadId });
    const reply = await sendToTab(
      tab.id,
      { type: "SEND_DM", text: dm.text, expect: dm.userId || null, expectName: dm.author || null },
      "scan.js",
    );
    result =
      reply?.ok === false
        ? { ok: false, sent: false, error: reply.error || "không gửi được" }
        : reply?.result || { ok: false, sent: false, error: "content script không phản hồi" };
  } catch (err) {
    result = { ok: false, sent: false, error: (err instanceof Error ? err.message : String(err)) };
  }
  try {
    await api("POST", "/api/bridge/result", { taskId: task.id, result });
  } catch {
    /* server tắt thì thôi; lần chạy sau releaseStale sẽ trả tin về hàng đợi */
  }
  await chrome.action.setBadgeText({ text: result?.ok ? "✓" : "!" });
  setTimeout(() => chrome.action.setBadgeText({ text: "" }), 5000);
  return result;
}

/** Prefer a platform that has an open tab (so the task can actually run). */
async function preferredBridgePlatform() {
  const tabs = await chrome.tabs.query({});
  const candidates = [];
  for (const [key, p] of Object.entries(PLATFORMS)) {
    const has = tabs.some((t) => {
      try {
        const host = new URL(t.url || "").hostname.replace(/^www\./, "");
        return p.hosts.some((h) => host === h || host.endsWith(`.${h}`));
      } catch {
        return false;
      }
    });
    if (has) candidates.push(key);
  }
  if (!candidates.length) return null;
  // Round-robin so one platform cannot starve the others.
  const state = ((await chrome.storage.local.get("bridgeRR")) as any).bridgeRR || 0;
  const pick = candidates[state % candidates.length];
  await chrome.storage.local.set({ bridgeRR: state + 1 });
  return pick;
}
