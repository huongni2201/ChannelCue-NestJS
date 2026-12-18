// net-hook.ts chạy ở MAIN world, học doc_id/variables từ chính request của
// Facebook rồi nhận lệnh qua postMessage. Ở đây chỉ là phía gọi.

const RELAY_CHANNEL = "__rvRelay";
let relaySeq = 0;
const relayPending = new Map();


/** Gắn listener nhận trả lời từ net-hook. Gọi đúng một lần (index.ts giữ cờ chống nạp đôi). */
export function installRelay() {
  window.addEventListener("message", (ev) => {
    if (ev.source !== window) return;
    const d = ev.data;
    // Lệnh của chính ta (from: "isolated") cũng dội về listener này; chỉ nhận trả lời của net-hook.
    if (!d || d.__rvChannel !== RELAY_CHANNEL || d.from === "isolated") return;
    const p = relayPending.get(d.id);
    if (!p) return;
    relayPending.delete(d.id);
    clearTimeout(p.timer);
    if (d.ok) p.resolve(d.result);
    else p.reject(new Error(d.error || "relay lỗi"));
   });
}

/** Gửi lệnh sang net-hook (MAIN world) và chờ trả lời. */
export function relay(cmd: string, args?: unknown, timeoutMs = 25000): Promise<any> {
  return new Promise((resolve, reject) => {
    const id = `rv${Date.now().toString(36)}${(relaySeq += 1)}`;
    const timer = setTimeout(() => {
      relayPending.delete(id);
      reject(new Error(`relay timeout (${cmd})`));
    }, timeoutMs);
    relayPending.set(id, { resolve, reject, timer });
    window.postMessage(
      { __rvChannel: RELAY_CHANNEL, from: "isolated", id, cmd, args },
      location.origin,
    );
  });
}

export const FEED_OPS = [
  /^GroupsCometFeedRegularStoriesPaginationQuery$/,
  /^GroupsCometGYSJFeed/,
  /^GroupsCometDiscussionLayoutRootQuery$/,
  /^GroupsCometRootQuery$/,
  /Feed.*Query$/,
];
export const COMMENT_OPS = [
  /^CommentListComponentsPaginationQuery$/,
  /Comment.*PaginationQuery$/,
  /Comments.*Query$/,
];

/** Chọn operation đã học khớp mẫu ưu tiên (mới học nhất trước). */
export function pickOp(list: {docId: string; friendlyName: string; at: number; variables: unknown}[], patterns: RegExp[]) {
  for (const re of patterns) {
    const hits = list.filter((o) => o && o.docId && re.test(o.friendlyName));
    if (hits.length) return hits.sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  }
  return null;
}

/**
 * Vá variables mẫu đã học: thay group id + số lượng + cursor.
 * Chỉ đụng khoá đúng tên, không đoán bừa.
 */
export function patchVars(template: any, { groupId, count, cursor }: any = {}) {
  let changed: string[] = [];
  let clone;
  try {
    clone = JSON.parse(JSON.stringify(template || {}));
  } catch {
    return { vars: template, changed };
  }
  const walkVars = (node: Record<string, unknown>) => {
    if (!node || typeof node !== "object") return;
    for (const k of Object.keys(node)) {
      const v = node[k];
      if (v && typeof v === "object") {
        walkVars(v as Record<string, unknown>);
        continue;
      }
      if (typeof v === "number" && count && /^(count|first|pageSize|limit)$/i.test(k)) {
        node[k] = count;
        changed.push(k);
        continue;
      }
      if (groupId && /^(group_?id|groupID)$/i.test(k)) {
        node[k] = groupId;
        changed.push(k);
        continue;
      }
      if (cursor && /^cursor$/i.test(k) && typeof v === "string") {
        node[k] = cursor;
        changed.push(k);
      }
    }
  };
  walkVars(clone);
  return { vars: clone, changed };
}
