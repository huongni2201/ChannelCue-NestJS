/**
 * Bộ điều phối "Săn khách" phía extension: chọn tab phù hợp, gọi content/scan trong tab,
 * áp hạn mức an toàn trong ngày và đẩy lead về dashboard /api/extension/leads.
 */
import { assertCap, bumpUsage, capStatus, DAILY_CAPS } from "./caps.ts";
import { waitTabComplete } from "./tabs.ts";

/* ------------------------------ chọn tab -------------------------------- */

function isFacebookTab(tab: chrome.tabs.Tab) {
  try {
    return new URL(tab.url || "").hostname.endsWith("facebook.com");
  } catch {
    return false;
  }
}

/** Tab Facebook đang mở mà ta có thể chạy scan trong đó. */
export async function findScanTab({ preferActive = true }: any = {}) {
  const tabs = await chrome.tabs.query({ url: ["https://*.facebook.com/*"] });
  if (!tabs.length) return null;
  if (preferActive) {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active && isFacebookTab(active)) return active;
  }
  const groupTab = tabs.find((t) => /\/groups\/[^/]+/.test(t.url || ""));
  return groupTab || tabs.find((t) => /facebook\.com/.test(t.url || "")) || tabs[0];
}

/** Gửi message vào tab; nếu content script chưa nạp thì inject scan.js rồi thử lại. */
export async function callScan(tabId: number | undefined, type: string, options = {}) {
  if (tabId == null) throw new Error("Tab không còn khả dụng.");
  try {
    return await chrome.tabs.sendMessage(tabId, { type, options });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["scan.js"] });
    return chrome.tabs.sendMessage(tabId, { type, options });
  }
}

/* --------------------------- đẩy lead về server -------------------------- */

export async function pushLeads({ serverUrl, groupId, source, leads, stats }: {serverUrl: string; groupId?: string | null; source: string; leads: unknown[]; stats?: object}) {
  const res = await fetch(`${serverUrl}/api/extension/leads`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ platform: "facebook", groupId, source, leads, stats }),
  });
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) throw new Error(data.error || `dashboard HTTP ${res.status}`);
  return data;
}

/* ------------------------------- hành động ------------------------------ */

/** Quét feed nhóm đang mở (hoặc groupId chỉ định) và đẩy lead về dashboard. */
export async function scanFeed({ serverUrl, groupId, keywords = [], maxPosts = 30, scrollRounds = 3, requirePhone = false, tabId }: any = {}) {
  await assertCap("readPosts", 1);

  let tab: chrome.tabs.Tab | null = tabId ? await chrome.tabs.get(Number(tabId)) : await findScanTab();
  if (tab?.id == null) {
    throw new Error("Không có tab Facebook nào đang mở. Mở nhóm cần quét rồi thử lại.");
  }

  // Nếu chỉ định nhóm khác nhóm đang mở → điều hướng tab tới nhóm đó.
  if (groupId) {
    const want = `https://www.facebook.com/groups/${groupId}/`;
    const currentGroup = (tab.url || "").match(/facebook\.com\/groups\/(\d+)/)?.[1];
    if (currentGroup !== String(groupId)) {
      await chrome.tabs.update(tab.id, { url: want, active: false });
      await waitTabComplete(tab.id, 25000);
      tab = await chrome.tabs.get(tab.id);
      if (tab?.id == null) throw new Error("Tab đã đóng.");
    }
  }

  const reply = await callScan(tab.id, "SCAN_HARVEST", { maxPosts, scrollRounds, keywords, requirePhone });
  if (!reply?.ok) throw new Error(reply?.error || "scan.js không phản hồi");
  const result = reply.result || {};

  // Lọc lead có SĐT, kèm ngữ cảnh nhóm.
  const gid = groupId || result.page?.groupId || (tab.url || "").match(/groups\/(\d+)/)?.[1] || null;
  const leads = (result.posts || []).map((p: Record<string, any>) => ({
    author: p.author,
    text: p.text,
    postUrl: p.postUrl,
    phones: p.phones || [],
    groupId: gid,
    intent: p.intent,
    source: "extension-feed",
  }));

  await bumpUsage("readPosts", Math.min(result.scanned || 0, DAILY_CAPS.readPosts));

  let pushed = null;
  if (leads.length) {
    pushed = await pushLeads({
      serverUrl,
      groupId: gid,
      source: "extension-feed",
      leads,
      stats: { scanned: result.scanned, kept: result.kept, withPhone: result.withPhone },
    }).catch((err) => ({ error: `Quét xong nhưng không lưu được dữ liệu khách. ${(err instanceof Error ? err.message : String(err))}` }));
  }

  return {
    ok: !pushed?.error,
    error: pushed?.error,
    tabId: tab.id,
    page: result.page,
    scanned: result.scanned,
    kept: result.kept,
    withPhone: result.withPhone,
    leads,
    pushed,
    caps: await capStatus(),
  };
}

/** Quét bình luận của bài đang mở. */
export async function scanComments({ serverUrl, maxComments = 60, expand = 2, tabId, url }: any = {}) {
  await assertCap("readComments", 1);
  const tab = await openInScanTab(tabId, url);

  const reply = await callScan(tab.id, "SCAN_COMMENTS", { maxComments, expand });
  if (!reply?.ok) throw new Error(reply?.error || "scan.js không phản hồi");
  const result = reply.result || {};

  const leads = [];
  const postPhones = result.postPhones || [];
  if (postPhones.length) {
    leads.push({
      author: "",
      text: result.postText || "",
      postUrl: result.postUrl,
      phones: postPhones,
      source: "extension-comments",
      groupId: null,
      intent: "unknown",
    });
  }
  for (const c of result.comments || []) {
    if (!c.phones?.length) continue;
    leads.push({
      author: c.author,
      text: c.text,
      postUrl: result.postUrl,
      phones: c.phones,
      source: "extension-comments",
      groupId: null,
      intent: "unknown",
      inComments: true,
    });
  }

  await bumpUsage("readComments", Math.max(1, result.count || 0));

  let pushed = null;
  if (leads.length) {
    pushed = await pushLeads({
      serverUrl,
      groupId: null,
      source: "extension-comments",
      leads,
      stats: { comments: result.count, expandClicks: result.expandClicks },
    }).catch((err) => ({ error: `Quét xong nhưng không lưu được dữ liệu khách. ${(err instanceof Error ? err.message : String(err))}` }));
  }

  return { ok: !pushed?.error, error: pushed?.error, tabId: tab.id, postUrl: result.postUrl, count: result.count, leads, pushed, caps: await capStatus() };
}

/** Lấy tab quét; có url (việc dashboard giao) thì mở bài đó trước. */
async function openInScanTab(tabId?: number, url?: string) {
  let tab: chrome.tabs.Tab | null = tabId ? await chrome.tabs.get(Number(tabId)) : await findScanTab();
  if (!tab && url) tab = await chrome.tabs.create({ url, active: false });
  if (tab?.id == null) throw new Error("Không có tab Facebook nào đang mở.");
  if (url && tab.url !== url) {
    await chrome.tabs.update(tab.id, { url, active: false });
    await waitTabComplete(tab.id, 25000);
    await new Promise((r) => setTimeout(r, 2500));
    tab = await chrome.tabs.get(tab.id);
    if (tab?.id == null) throw new Error("Tab đã đóng.");
  }
  return tab;
}

/** Lấy danh sách nhóm đã tham gia. */
export async function harvestGroups({ tabId, max = 1000 }: any = {}) {
  let tab: chrome.tabs.Tab | null = tabId ? await chrome.tabs.get(Number(tabId)) : await findScanTab();
  if (tab?.id == null) throw new Error("Không có tab Facebook nào đang mở.");
  if (!/\/groups\/joins/.test(tab.url || "")) {
    await chrome.tabs.update(tab.id, { url: "https://www.facebook.com/groups/joins/?nav_source=navbar", active: false });
    await waitTabComplete(tab.id, 25000);
    await new Promise((r) => setTimeout(r, 2500));
    tab = await chrome.tabs.get(tab.id);
    if (tab?.id == null) throw new Error("Tab đã đóng.");
  }
  const reply = await callScan(tab.id, "SCAN_GROUPS", { max });
  if (!reply?.ok) throw new Error(reply?.error || "scan.js không phản hồi");
  return reply.result;
}

/** Đẩy bài bằng bình luận. */
export async function bumpPost({ message, dryRun = false, tabId, url }: any = {}) {
  if (!dryRun) await assertCap("bumps", 1);
  const tab = await openInScanTab(tabId, url);
  const reply = await callScan(tab.id, "SCAN_BUMP", { message, dryRun });
  if (!reply?.ok) throw new Error(reply?.error || "scan.js không phản hồi");
  const result = reply.result || {};
  if (!dryRun && result.ok && result.sent) await bumpUsage("bumps", 1);
  return { ...result, tabId: tab.id, caps: await capStatus() };
}

