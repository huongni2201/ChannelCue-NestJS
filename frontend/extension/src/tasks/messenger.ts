import { waitTabComplete } from "./tabs.ts";

const MESSENGER_ROOT = "https://www.facebook.com/messages/";

/**
 * Tab Messenger đang mở đúng hội thoại này (nếu có).
 *
 * Trả `null` khi có `key` mà không tab nào khớp — TUYỆT ĐỐI không trả một tab
 * Messenger bất kỳ, vì người gọi sẽ gõ tin vào đó và gửi nhầm người.
 */
export function findMessengerTab(key: string | null) {
  return chrome.tabs.query({ url: "https://*.facebook.com/messages*" }).then((tabs) => {
    if (!key) return null;
    return tabs.find((t) => String(t.url || "").includes(key) || String(t.title || "").includes(key)) || null;
  });
}

/**
 * Chuẩn bị một tab Messenger ở đúng hội thoại với `userId` rồi trả về tab.
 *
 * Bắt buộc có người nhận: thiếu `userId`/`threadId` thì ném lỗi luôn, không đoán
 * bừa. Trước đây hàm này rơi về tab Messenger đang mở sẵn nên tin nhắn có thể
 * rơi vào hội thoại của người khác.
 */
export async function ensureMessengerTab({ tabId, userId, threadId }: any = {}) {
  const target = threadId || userId;
  if (tabId) {
    const tab = await chrome.tabs.get(tabId);
    const url = String(tab?.url || "");
    if (/facebook\.com\/messages/.test(url)) return tab;
    if (!target) throw new Error("thiếu người nhận nên không mở được hội thoại Messenger");
    const to = `${MESSENGER_ROOT}t/${encodeURIComponent(target)}`;
    await chrome.tabs.update(tabId, { url: to });
    await waitTabComplete(tabId, 45000);
    return await chrome.tabs.get(tabId);
  }

  if (!target) throw new Error("thiếu người nhận nên không mở được hội thoại Messenger");

  const existing = await findMessengerTab(String(target));
  if (existing) return existing;

  const tab = await chrome.tabs.create({
    url: `${MESSENGER_ROOT}t/${encodeURIComponent(target)}`,
    active: false,
  });
  if (tab.id == null) throw new Error("Tab Messenger không có mã.");
  await waitTabComplete(tab.id, 45000);
  return await chrome.tabs.get(tab.id);
}
