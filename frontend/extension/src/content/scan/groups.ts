import { detect } from "./detect.ts";
import { absolutize, norm, sleep } from "./dom.ts";

function collect(out: Map<string, any>, max: number) {
  let last: HTMLElement | null = null;
  for (const a of document.querySelectorAll<HTMLElement>('a[href*="/groups/"]')) {
    last = a;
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
  return last;
}

/**
 * Danh sách nhóm đã tham gia từ trang /groups/joins.
 * Facebook chỉ tải ~20 nhóm đầu, phần còn lại tải khi cuộn: cuộn tới khi số nhóm đứng yên 4 vòng liền,
 * đủ `max`, hoặc hết `maxMs`. (shortcut: giới hạn thời gian 3 phút, tăng nếu >2000 nhóm.)
 */
export async function groups({ max = 200, maxMs = 180_000 }: any = {}) {
  const out = new Map();
  const t0 = Date.now();
  let still = 0, lastSize = -1;
  while (out.size < max && Date.now() - t0 < maxMs && still < 4) {
    const last = collect(out, max);
    still = out.size === lastSize ? still + 1 : 0;
    lastSize = out.size;
    // Cuộn cả cửa sổ lẫn phần tử cuối: trang nhóm có thể dùng vùng cuộn lồng nhau.
    window.scrollTo(0, document.documentElement.scrollHeight);
    last?.scrollIntoView({ block: "end" });
    await sleep(1200 + Math.random() * 600);
  }
  window.scrollTo(0, 0);
  return { ok: true, kind: "groups", page: detect(), count: out.size, groups: [...out.values()], complete: still >= 4 };
}
