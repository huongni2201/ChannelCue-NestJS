import fs from "node:fs";
import type { Page } from "playwright-core";
import { isTransientStatusText } from "./reply-status.js";

/** Chờ ảnh/video mới xuất hiện trong câu trả lời cuối (trang hết "đang trả lời"), rồi tải về qua chính trang để có cookie. */
export async function waitMedia(
  page: Page,
  kind: "image" | "video",
  {
    reply,
    minRootCount = 0,
    excludeUrls,
    allowDocumentFallback = false,
    isBusy,
    isDone,
    readText,
    checkUsable,
    timeoutMs,
    textOnlyGraceMs = 8_000,
    pollMs = 1_000,
    stableMs = 1_500,
  }: {
    reply: string;
    minRootCount?: number;
    excludeUrls?: string[];
    allowDocumentFallback?: boolean;
    isBusy?: () => Promise<boolean>;
    isDone?: () => Promise<boolean>;
    readText?: () => Promise<string>;
    checkUsable?: () => Promise<void>;
    timeoutMs?: number;
    textOnlyGraceMs?: number;
    pollMs?: number;
    stableMs?: number;
  },
): Promise<{ buf: Buffer; type: string }> {
  const end = Date.now() + (timeoutMs ?? (kind === "video" ? 10 : 3) * 60_000);
  let stableSrc = "";
  let stableSince = 0;
  let textOnly = "";
  let textOnlySince = 0;
  const useExtendedProbe = !!(excludeUrls?.length || allowDocumentFallback);

  while (Date.now() < end) {
    if (checkUsable) await checkUsable();
    const busy = isBusy ? await isBusy().catch(() => false) : false;
    const probeArg: [string, string, number] | [string, string, number, string[], boolean] = useExtendedProbe
      ? [reply, kind === "video" ? "video" : "img", minRootCount, excludeUrls || [], allowDocumentFallback]
      : [reply, kind === "video" ? "video" : "img", minRootCount];
    const probe = busy
      ? { hasReply: false, src: "", pending: false }
      : await page.evaluate((arg) => {
          const [sel, tag, minCount, excludedList, docFallback] = arg;
          const excluded = new Set(excludedList || []);
          const isIgnoredUrl = (u: string) => !u || excluded.has(u) || /\/(?:videos|images)\/landing\//i.test(u);
          const isInsideComposer = (el: Element) => !!el.closest("form, [contenteditable='true'], [data-testid*='composer' i], [data-testid*='user' i], [data-message-author-role='user']");

          // Tìm khung trả lời cuối cùng (hỗ trợ danh sách selector ưu tiên theo thứ tự, phân tách bằng dấu phẩy).
          const selectors = sel.split(",").map((s) => s.trim()).filter(Boolean);
          let last: Element | undefined;
          for (const s of selectors) {
            const list = [...document.querySelectorAll(s)].filter((el) => !isInsideComposer(el));
            if (list.length > minCount) { last = list[list.length - 1]; break; }
          }

          const walk = (node: ParentNode, q: string): Element[] => {
            const found: Element[] = [...node.querySelectorAll(q)];
            for (const el of node.querySelectorAll("*")) {
              if (el.shadowRoot) found.push(...walk(el.shadowRoot, q));
            }
            return found;
          };

          const inspectScope = (scope: ParentNode) => {
            const nodes = walk(scope, tag).filter((el) => !isInsideComposer(el));
            if (tag === "video") {
              for (let i = nodes.length - 1; i >= 0; i--) {
                const vid = nodes[i] as HTMLVideoElement;
                const url = vid.currentSrc || vid.src || (vid.querySelector("source") as HTMLSourceElement | null)?.src || "";
                if (url && !isIgnoredUrl(url)) return { src: url, pending: false };
              }
              return { src: "", pending: nodes.some((n) => {
                const vid = n as HTMLVideoElement;
                const u = vid.currentSrc || vid.src || (vid.querySelector("source") as HTMLSourceElement | null)?.src || "";
                return !u || !isIgnoredUrl(u);
              }) };
            }

            // Chọn ảnh lớn nhất đã tải xong (bỏ qua avatar/icon nhỏ < 256px).
            let bestSrc = "";
            let bestArea = 0;
            let pending = walk(scope, "generated-image, single-image").length > 0;
            for (const node of nodes) {
              const img = node as HTMLImageElement;
              const url = img.currentSrc || img.src || "";
              if (url && isIgnoredUrl(url)) continue;
              if (!img.complete) { pending = true; continue; }
              const w = img.naturalWidth || 0;
              const h = img.naturalHeight || 0;
              if (w === 0 && h === 0 && img.getBoundingClientRect().width >= 150) { pending = true; continue; }
              if (w < 256 || h < 256) continue;
              if (!url) { pending = true; continue; }
              const area = w * h;
              if (area >= bestArea) {
                bestArea = area;
                bestSrc = url;
              }
            }
            return { src: bestSrc, pending };
          };

          if (last) {
            const res = inspectScope(last);
            if (res.src || !docFallback) return { hasReply: true, ...res };
            const docRes = inspectScope(document);
            return { hasReply: true, src: docRes.src, pending: res.pending || docRes.pending };
          }
          if (docFallback) {
            const docRes = inspectScope(document);
            if (docRes.src || docRes.pending) return { hasReply: true, ...docRes };
          }
          return { hasReply: false, src: "", pending: false };
        }, probeArg).catch(() => ({ hasReply: false, src: "", pending: false }));

    if (probe.src) {
      textOnly = "";
      textOnlySince = 0;
      if (probe.src !== stableSrc) {
        stableSrc = probe.src;
        stableSince = Date.now();
      } else if (Date.now() - stableSince >= stableMs) {
        return downloadMedia(page, probe.src, kind, reply);
      }
    } else {
      stableSrc = "";
      stableSince = 0;
      // Nếu AI đã trả lời xong hoàn toàn bằng chữ (không có ảnh/video hay khung đang tải) thì báo lỗi sớm kèm phản hồi thật của AI.
      if (!busy && probe.hasReply && !probe.pending && readText) {
        const done = isDone ? await isDone().catch(() => false) : true;
        const text = done ? (await readText().catch(() => "")).trim() : "";
        if (done && text && !isTransientStatusText(text)) {
          if (text !== textOnly) {
            textOnly = text;
            textOnlySince = Date.now();
          } else if (Date.now() - textOnlySince >= textOnlyGraceMs) {
            const snippet = text.replace(/\s+/g, " ").slice(0, 180);
            throw new Error(`AI không tạo ${kind === "video" ? "video" : "ảnh"} mà trả lời bằng chữ: "${snippet}"`);
          }
        } else {
          textOnly = "";
          textOnlySince = 0;
        }
      } else {
        textOnly = "";
        textOnlySince = 0;
      }
    }
    await page.waitForTimeout(pollMs);
  }
  throw new Error(`AI không tạo được ${kind === "video" ? "video" : "ảnh"} kịp (có thể cần gói trả phí hoặc đã hết lượt)`);
}

/**
 * Trích pixel sạch trực tiếp từ thẻ <img> đã giải mã qua <canvas> (không dính header/thanh nhập/overlay).
 * Hoạt động ngay cả khi blob: URL đã bị ứng dụng revoke sau onload hoặc fetch() bị CSP chặn, miễn là ảnh cùng nguồn (như blob: của Gemini).
 */
export async function extractImageViaCanvas(page: Page, src: string, replySel?: string): Promise<string> {
  return page.evaluate(([targetSrc, sel]) => {
    const walk = (node: ParentNode, q: string): Element[] => {
      const found: Element[] = [...node.querySelectorAll(q)];
      for (const el of node.querySelectorAll("*")) {
        if (el.shadowRoot) found.push(...walk(el.shadowRoot, q));
      }
      return found;
    };

    let root: ParentNode = document;
    if (sel) {
      for (const s of sel.split(",").map((x) => x.trim()).filter(Boolean)) {
        const list = [...document.querySelectorAll(s)];
        if (list.length) { root = list[list.length - 1]; break; }
      }
    }

    const imgs = walk(root, "img") as HTMLImageElement[];
    let best: HTMLImageElement | null = null;
    let bestArea = 0;
    for (const img of imgs) {
      if (!img.complete || img.naturalWidth < 256 || img.naturalHeight < 256) continue;
      const u = img.currentSrc || img.src || "";
      if (targetSrc && u === targetSrc) { best = img; break; }
      const area = img.naturalWidth * img.naturalHeight;
      if (area >= bestArea) { bestArea = area; best = img; }
    }
    if (!best) return "";
    try {
      const canvas = document.createElement("canvas");
      canvas.width = best.naturalWidth;
      canvas.height = best.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return "";
      ctx.drawImage(best, 0, 0);
      return canvas.toDataURL("image/png");
    } catch {
      return "";
    }
  }, [src, replySel || ""] as const).catch(() => "");
}

export async function downloadMedia(page: Page, src: string, kind: "image" | "video", replySel?: string) {
  const wantPrefix = kind === "video" ? "video/" : "image/";
  if (/^https?:/.test(src)) {
    const r = await page.context().request.get(src, { headers: { Referer: page.url() } }).catch(() => null);
    if (r && r.ok()) {
      const ct = (r.headers()["content-type"] || "").split(";")[0].trim().toLowerCase();
      if (!ct || ct.startsWith(wantPrefix) || ct === "application/octet-stream" || ct === "binary/octet-stream" || (kind === "video" && ct === "application/mp4")) {
        const buf = await r.body();
        if (buf.length > 512) return { buf, type: ct && ct.startsWith(wantPrefix) ? ct : (kind === "video" ? "video/mp4" : "image/png") };
      }
    }
  }
  // blob:/data: hoặc URL cần ngữ cảnh trình duyệt
  const d = await page.evaluate(async (u) => {
    try {
      const b = await (await fetch(u)).blob();
      return await new Promise<string>((ok) => { const f = new FileReader(); f.onload = () => ok(f.result as string); f.readAsDataURL(b); });
    } catch {
      return "";
    }
  }, src).catch(() => "");
  const m = /^data:([^;]+);base64,(.*)$/s.exec(d);
  if (m) {
    const buf = Buffer.from(m[2], "base64");
    if (buf.length > 512) return { buf, type: m[1] };
  }

  // Với ảnh: vẽ trực tiếp từ <img> đã giải mã sang <canvas> để lấy đủ độ phân giải gốc, không bị chụp dính UI (header / ô nhập).
  if (kind === "image") {
    const canvasDataUrl = await extractImageViaCanvas(page, src, replySel);
    const cm = /^data:([^;]+);base64,(.*)$/s.exec(canvasDataUrl);
    if (cm) {
      const buf = Buffer.from(cm[2], "base64");
      if (buf.length > 512) return { buf, type: cm[1] };
    }
  }

  // Dự phòng cho video dùng MSE/HLS (blob: không fetch được): thử bấm nút Tải xuống của trang AI.
  if (kind === "video") {
    const dlBtn = page.locator([
      'a[download]',
      'button[aria-label*="Download" i]',
      'button[aria-label*="Tải xuống" i]',
      '[data-testid*="download" i]',
    ].join(", ")).last();
    if (await dlBtn.isVisible().catch(() => false)) {
      const waitDl = page.waitForEvent("download", { timeout: 20_000 }).catch(() => null);
      await dlBtn.click({ timeout: 5000 }).catch(() => {});
      const dl = await waitDl;
      const dlPath = dl ? await dl.path().catch(() => null) : null;
      if (dlPath && fs.existsSync(dlPath)) {
        const buf = fs.readFileSync(dlPath);
        if (buf.length > 512) {
          const name = (dl?.suggestedFilename() || "").toLowerCase();
          const type = name.endsWith(".webm") ? "video/webm" : name.endsWith(".mov") ? "video/quicktime" : "video/mp4";
          return { buf, type };
        }
      }
    }
  }

  // Dự phòng cuối cho ảnh cross-origin bị taint canvas: cuộn vào giữa khung nhìn rồi chụp phần tử <img> lớn nhất.
  if (kind === "image" && replySel) {
    const firstSel = replySel.split(",")[0].trim();
    const imgLoc = page.locator(`${firstSel}`).last().locator("img").filter({ has: page.locator(":scope") });
    const count = await imgLoc.count().catch(() => 0);
    let bestIdx = -1;
    let bestArea = 0;
    for (let i = 0; i < count; i++) {
      const area = await imgLoc.nth(i).evaluate((el) => {
        const img = el as HTMLImageElement;
        return img.naturalWidth >= 256 && img.naturalHeight >= 256 ? img.naturalWidth * img.naturalHeight : 0;
      }).catch(() => 0);
      if (area >= bestArea) { bestArea = area; bestIdx = i; }
    }
    if (bestIdx >= 0) {
      await imgLoc.nth(bestIdx).scrollIntoViewIfNeeded().catch(() => {});
      const buf = await imgLoc.nth(bestIdx).screenshot({ type: "png" });
      if (buf.length > 512) return { buf, type: "image/png" };
    }
  }
  throw new Error("không tải được kết quả từ trang AI");
}
