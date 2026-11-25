import { detect } from "./detect.ts";
import { absolutize, norm } from "./dom.ts";

/** Danh sách nhóm đã tham gia từ trang /groups/joins. */
export function groups({ max = 200 }: any = {}) {
  const out = new Map();
  for (const a of document.querySelectorAll<HTMLElement>('a[href*="/groups/"]')) {
    const url = absolutize(a.getAttribute("href"));
    if (!url) continue;
    const m = url.match(/facebook\.com\/groups\/(\d+|[A-Za-z0-9._-]+)/);
    if (!m) continue;
    const gid = m[1];
    if (["joins", "feed", "discover", "create"].includes(gid)) continue;
    let name = norm(a.innerText || a.textContent);
    if (!name || name.length < 2) name = norm(a.getAttribute("aria-label")) || "";
    if (!name || name.length < 2 || name.length > 120) continue;
    if (/^(Xem nhóm|Xem thêm|Tham gia|Join|Xem tất cả)$/i.test(name)) continue;
    if (!out.has(gid)) out.set(gid, { groupId: gid, name, url: `https://www.facebook.com/groups/${gid}/` });
    if (out.size >= max) break;
  }
  return { ok: true, kind: "groups", page: detect(), count: out.size, groups: [...out.values()] };
}
