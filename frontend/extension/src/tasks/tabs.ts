/** Việc chung với tab Chrome: tab đang hoạt động, gửi message (tự tiêm script nếu chưa nạp), chờ tải xong. */
import { PLATFORMS, urlMatchesPlatform } from "../platforms/registry.ts";

export async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab || null;
}

export async function sendToTab(tabId: number | undefined, message: unknown, file = "content.js") {
  if (tabId == null) throw new Error("Tab không còn khả dụng.");
  try {
    const reply = await chrome.tabs.sendMessage(tabId, message);
    if (reply !== undefined) return reply;
    throw new Error("no reply");
  } catch (err) {
    // Content script not yet injected (e.g. page loaded before install): inject on demand.
    await chrome.scripting.executeScript({ target: { tabId }, files: [file] });
    return chrome.tabs.sendMessage(tabId, message);
  }
}


export function waitTabComplete(tabId: number, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      resolve(true);
    };
    const listener = (id: number, info: {status?: string}) => {
      if (id === tabId && info.status === "complete") finish();
    };
    chrome.tabs.onUpdated.addListener(listener);
    const timer = setTimeout(finish, timeoutMs);
    // Nếu tab đã complete sẵn thì thoát sớm.
    chrome.tabs.get(tabId).then((t) => {
      if (t?.status === "complete") setTimeout(finish, 800);
    }).catch(() => {});
  });
}

export async function tabsForPlatform(platform: string) {
  const p = PLATFORMS[platform];
  return p ? (await chrome.tabs.query({})).filter((t) => urlMatchesPlatform(t.url, p)) : [];
}
