import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright-core";
import { RateLimitError } from "./types.js";

const FILE_MIMES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
};

/** Log gỡ lỗi cho web chat AI: tiền tố [webchat] để dễ lọc. */
export const wlog = (tag: string, msg: string) => console.log(`[webchat:${tag}] ${msg}`);

const BACKDROP_SELECTOR = ".cdk-overlay-backdrop-showing";
const OVERLAY_DIALOG_SELECTOR = [
  '.cdk-overlay-container mat-dialog-container',
  '.cdk-overlay-container [role="dialog"]',
  '.cdk-overlay-container [role="alertdialog"]',
].join(", ");
const OVERLAY_BUTTON_SELECTOR = '.cdk-overlay-container button, .cdk-overlay-container [role="button"]';

const OVERLAY_ACCEPT_RE = /^(?:đồng\s*ý|tôi\s+đồng\s*ý|chấp\s+nhận(?:\s+tất\s+cả)?|xác\s+nhận|tiếp\s+tục|đã\s+hiểu|cho\s+phép|agree|i\s+agree|accept(?:\s+all)?|confirm|continue|got\s+it|allow|ok|okay)$/i;
const OVERLAY_DISMISS_RE = /^(?:đóng|bỏ\s+qua|không,?\s*cảm\s+ơn|để\s+sau|close|dismiss|no\s+thanks|not\s+now|skip)$/i;

interface OverlayButtonCandidate {
  index: number;
  text: string;
  ariaLabel?: string;
}

/** Chọn nút hành động phù hợp nhất trên hộp thoại overlay: ưu tiên nút đồng ý/xác nhận trước nút đóng/bỏ qua. */
export function pickOverlayButton(candidates: OverlayButtonCandidate[]): { index: number; label: string } | null {
  for (const c of candidates) {
    const label = c.text || c.ariaLabel || "";
    if ((c.text && OVERLAY_ACCEPT_RE.test(c.text)) || (c.ariaLabel && OVERLAY_ACCEPT_RE.test(c.ariaLabel))) {
      return { index: c.index, label };
    }
  }
  for (const c of candidates) {
    const label = c.text || c.ariaLabel || "";
    if ((c.text && OVERLAY_DISMISS_RE.test(c.text)) || (c.ariaLabel && OVERLAY_DISMISS_RE.test(c.ariaLabel))) {
      return { index: c.index, label };
    }
  }
  return null;
}

interface OverlayInfo {
  text: string;
  action: { index: number; label: string } | null;
}

async function inspectOverlay(page: Page): Promise<OverlayInfo | null> {
  const raw = await page.evaluate(([backdropSel, dialogSel, btnSel]) => {
    const isVisible = (el: Element): boolean => {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const hasBackdrop = !!document.querySelector(backdropSel);
    const hasDialog = [...document.querySelectorAll(dialogSel)].some(isVisible);
    if (!hasBackdrop && !hasDialog) return null;

    const text = (document.querySelector(".cdk-overlay-container")?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 200);
    const labelOf = (el: Element): string => {
      const mdc = el.querySelector(".mdc-button__label");
      if (mdc) {
        const t = (mdc.textContent || "").replace(/\s+/g, " ").trim();
        if (t) return t;
      }
      const clone = el.cloneNode(true) as Element;
      clone.querySelectorAll("mat-icon, svg, [aria-hidden='true']").forEach((n) => n.remove());
      const clean = (clone.textContent || "").replace(/\s+/g, " ").trim();
      return clean || (el.textContent || "").replace(/\s+/g, " ").trim();
    };

    const buttons: { index: number; text: string; ariaLabel: string }[] = [];
    const allButtons = [...document.querySelectorAll(btnSel)];
    allButtons.forEach((el, index) => {
      if (!isVisible(el)) return;
      if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return;
      if (el.closest('[role="menu"], .mat-mdc-menu-panel, .mat-menu-panel')) return;
      buttons.push({
        index,
        text: labelOf(el),
        ariaLabel: (el.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim(),
      });
    });
    return { text, buttons };
  }, [BACKDROP_SELECTOR, OVERLAY_DIALOG_SELECTOR, OVERLAY_BUTTON_SELECTOR] as const).catch(() => null);

  if (!raw) return null;
  return { text: raw.text, action: pickOverlayButton(raw.buttons) };
}

async function clickOverlayAction(page: Page, action: { index: number; label: string }): Promise<void> {
  const btn = page.locator(OVERLAY_BUTTON_SELECTOR).nth(action.index);
  const ok = await btn.click({ timeout: 3000 }).then(() => true, () => false);
  if (!ok) {
    await btn.evaluate((el) => (el as HTMLElement).click()).catch(() => {});
  }
}

/**
 * Đóng hộp thoại/menu overlay (Angular CDK) đang chắn chuột — vd. hộp thoại đồng ý tải tệp ("Đồng ý"), menu tải tệp, popup giới thiệu của Gemini.
 * Ưu tiên bấm nút đồng ý/đóng trên hộp thoại, sau đó mới thử Escape và cuối cùng bấm vào lớp nền. Trả true nếu đã hết overlay.
 */
export async function dismissOverlays(page: Page, tag: string): Promise<boolean> {
  for (let i = 0; i < 3; i++) {
    const overlay = await inspectOverlay(page);
    if (!overlay) return true;
    if (overlay.action) {
      wlog(tag, `overlay đang chắn (lần ${i + 1}): "${overlay.text}" → bấm nút "${overlay.action.label}"`);
      await clickOverlayAction(page, overlay.action);
      await page.waitForTimeout(400);
      continue;
    }
    wlog(tag, `overlay đang chắn (lần ${i + 1}): "${overlay.text}" → bấm Escape`);
    await page.keyboard.press("Escape").catch(() => {});
    await page.waitForTimeout(400);
  }
  if (!(await inspectOverlay(page))) return true;
  wlog(tag, "không đóng được overlay → bấm vào lớp nền");
  await page.locator(BACKDROP_SELECTOR).last().click({ force: true, timeout: 2000 }).catch(() => {});
  await page.waitForTimeout(400);
  const gone = !(await inspectOverlay(page));
  if (!gone) wlog(tag, "overlay vẫn còn");
  return gone;
}

/** Đính kèm ảnh tham chiếu vào khung nhập của trang web AI (input file → nút tải lên → dán clipboard). */
export async function attachFiles(
  page: Page,
  files: string[] | undefined,
  { input, send }: { input: string; send?: string },
): Promise<boolean> {
  const valid = (files || []).filter((f) => f && fs.existsSync(f)).slice(0, 4);
  if (!valid.length) return true;

  let attached = false;
  // Dán mà trang không nhận vẫn chờ tải như cũ, nhưng trả false để bên tốn lượt không gửi thiếu ảnh.
  let confirmed = true;

  // 1. Trang đã có sẵn <input type="file"> (ChatGPT, Meta AI, Muse...)
  const directInput = page.locator('input[type="file"]:not([webkitdirectory])');
  if ((await directInput.count().catch(() => 0)) > 0) {
    try {
      await directInput.first().setInputFiles(valid);
      attached = true;
      wlog("attach", `đã đính kèm ${valid.length} tệp qua input[type=file]`);
    } catch { /* thử cách tiếp theo */ }
  }

  // 2. Nút mở menu / filechooser (Gemini Web, Muse...)
  for (let attempt = 0; !attached && attempt < 2; attempt++) {
    const uploadBtn = page.locator([
      'button[aria-label*="Add files" i]',
      'button[aria-label*="Upload" i]',
      'button[aria-label*="Attach" i]',
      'button[aria-label*="Add image" i]',
      'button[aria-label*="Add photo" i]',
      'button[aria-label*="Add media" i]',
      'button[aria-label*="Thêm tệp" i]',
      'button[aria-label*="Tải tệp" i]',
      'button[aria-label*="Đính kèm" i]',
      'button[aria-label*="Thêm ảnh" i]',
      'button[data-test-id*="upload" i]',
      'button[data-testid*="attach" i]',
      'button[data-testid*="upload" i]',
      'button.upload-card-button',
    ].join(", ")).first();

    if (!(await uploadBtn.isVisible().catch(() => false))) break;

    const directChooser = page.waitForEvent("filechooser", { timeout: 2000 }).catch(() => null);
    await uploadBtn.click({ timeout: 5000 }).catch(() => {});
    const chooser = await directChooser;
    if (chooser) {
      await chooser.setFiles(valid);
      attached = true;
      wlog("attach", `đã đính kèm ${valid.length} tệp qua filechooser trực tiếp`);
      break;
    }

    const afterInput = page.locator('input[type="file"]:not([webkitdirectory])');
    if ((await afterInput.count().catch(() => 0)) > 0) {
      try {
        await afterInput.first().setInputFiles(valid);
        attached = true;
        wlog("attach", `đã đính kèm ${valid.length} tệp qua input[type=file] sau khi bấm nút`);
        break;
      } catch { /* thử menu item */ }
    }

    const menuItem = page.locator([
      'button[data-test-id="local-images-files-uploader-button"]',
      '[role="menuitem"]:has-text("Upload")',
      '[role="menuitem"]:has-text("Attach")',
      '[role="menuitem"]:has-text("Add photo")',
      '[role="menuitem"]:has-text("Tải tệp")',
      '[role="menuitem"]:has-text("Tải lên")',
      '[role="menuitem"]:has-text("Đính kèm")',
      '[role="menuitem"]:has-text("Thêm ảnh")',
      'button:has-text("Upload files")',
      'button:has-text("Tải tệp lên")',
    ].join(", ")).first();
    if (await menuItem.isVisible().catch(() => false)) {
      const menuChooser = page.waitForEvent("filechooser", { timeout: 4000 }).catch(() => null);
      await menuItem.click({ timeout: 5000 }).catch(() => {});
      const c2 = await menuChooser;
      if (c2) {
        await c2.setFiles(valid);
        attached = true;
        break;
      }
    }

    // Gemini có thể mở hộp thoại xác nhận quyền ("Tạo nội dung từ hình ảnh và tệp" → "Đồng ý") thay vì bật filechooser ngay.
    const overlay = await inspectOverlay(page);
    if (overlay?.action) {
      const consentChooser = page.waitForEvent("filechooser", { timeout: 3000 }).catch(() => null);
      wlog("attach", `hộp thoại xác nhận khi tải tệp: "${overlay.text}" → bấm "${overlay.action.label}"`);
      await clickOverlayAction(page, overlay.action);
      const c3 = await consentChooser;
      if (c3) {
        await c3.setFiles(valid);
        attached = true;
        break;
      }
      await page.waitForTimeout(400);
      continue;
    }

    await page.keyboard.press("Escape").catch(() => {});
    break;
  }

  // 3. Dự phòng: dán ảnh trực tiếp vào khung nhập qua ClipboardEvent('paste')
  if (!attached) {
    await dismissOverlays(page, "attach");
    const payloads = valid.map((f) => ({
      name: path.basename(f),
      type: FILE_MIMES[path.extname(f).toLowerCase()] || "image/png",
      base64: fs.readFileSync(f).toString("base64"),
    }));
    const box = page.locator(input).first();
    await box.click({ timeout: 3000 }).catch(() => {});
    attached = await box.evaluate((el, items) => {
      try {
        const dt = new DataTransfer();
        for (const item of items) {
          const bin = atob(item.base64);
          const arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          dt.items.add(new File([arr], item.name, { type: item.type }));
        }
        const ev = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
        el.dispatchEvent(ev);
        return ev.defaultPrevented ? "handled" : "ignored";
      } catch {
        return "";
      }
    }, payloads).then((result) => {
      confirmed = result === "handled";
      return !!result;
    }, () => false);
  }

  if (!attached) {
    wlog("attach", `không đính kèm được ${valid.length} tệp (không thấy input file, nút tải tệp hay paste)`);
    return false;
  }

  // Chờ trang tải ảnh lên xong (hết spinner / nút gửi bật lại); nếu hiện hộp thoại xác nhận quyền sau khi chọn tệp thì bấm đồng ý luôn.
  // Video tải lên và được trang xử lý lâu hơn ảnh nhiều.
  const settleEnd = Date.now() + (valid.some((f) => path.extname(f).toLowerCase() === ".mp4") ? 5 * 60_000 : 15_000);
  await page.waitForTimeout(600);
  await dismissOverlays(page, "attach");
  await page.waitForTimeout(400);
  while (Date.now() < settleEnd) {
    const overlay = await inspectOverlay(page);
    if (overlay?.action) await dismissOverlays(page, "attach");
    const uploading = await page.locator('mat-progress-spinner, [role="progressbar"], [aria-label*="Uploading" i], [aria-label*="Đang tải" i]').first().isVisible().catch(() => false);
    const sendDisabled = send
      ? await page.locator(send).first().evaluate((el) => {
          const btn = el as HTMLButtonElement;
          return !!btn.disabled || btn.getAttribute("aria-disabled") === "true";
        }).catch(() => false)
      : false;
    if (!uploading && !sendDisabled) break;
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(400);
  return confirmed;
}

import { isTransientStatusText } from "./reply-status.js";
export { isTransientStatusText } from "./reply-status.js";

/** Chờ tới khi văn bản phản hồi không đổi `settleMs` và trang không còn "đang trả lời". */
export async function stableText(
  page: Page,
  read: () => Promise<string>,
  {
    isBusy,
    isTransient = isTransientStatusText,
    settleMs = 2500,
    settleFor,
    timeoutMs = 120_000,
  }: {
    isBusy?: () => Promise<boolean>;
    isTransient?: (text: string) => boolean;
    settleMs?: number;
    settleFor?: (text: string) => number | Promise<number>;
    timeoutMs?: number;
  } = {},
): Promise<string> {
  const end = Date.now() + timeoutMs;
  let last = "";
  let since = Date.now();
  let lastTransientLog = "";
  while (Date.now() < end) {
    const busy = isBusy ? await isBusy().catch(() => false) : false;
    const cur = (await read().catch(() => "")).trim();
    const transient = !cur || isTransient(cur);
    if (cur && transient && cur !== lastTransientLog) {
      lastTransientLog = cur;
      wlog("stable", `bỏ qua trạng thái tạm: "${cur.replace(/\s+/g, " ").slice(0, 80)}" (busy=${busy})`);
    }
    const waitMs = settleFor ? await Promise.resolve(settleFor(cur)).catch(() => settleMs) : settleMs;
    if (cur !== last || busy || transient) {
      last = cur;
      since = Date.now();
    } else if (Date.now() - since >= waitMs) {
      return cur;
    }
    await page.waitForTimeout(500);
  }
  const mins = Math.max(1, Math.round(timeoutMs / 60_000));
  if (last && isTransient(last)) {
    throw new Error(`AI vẫn đang xử lý ("${last.replace(/\s+/g, " ").slice(0, 60)}") quá ${mins} phút chưa trả kết quả`);
  }
  throw new Error(`AI không trả lời kịp (quá ${mins} phút)`);
}

/** Kiểm tra có BẤT KỲ phần tử nào khớp selector đang thực sự hiển thị (tránh bẫy `.first().isVisible()` bị phần tử ẩn che). */
export async function hasVisibleSelector(page: Page, selector: string, scopeSelector?: string): Promise<boolean> {
  return page.evaluate(([sel, scope]) => {
    const isVisible = (el: Element): boolean => {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const walk = (node: ParentNode): boolean => {
      for (const el of node.querySelectorAll(sel)) {
        if (isVisible(el)) return true;
      }
      for (const el of node.querySelectorAll("*")) {
        if (el.shadowRoot && walk(el.shadowRoot)) return true;
      }
      return false;
    };
    if (scope) {
      const roots = [...document.querySelectorAll(scope)];
      const last = roots.at(-1);
      return last ? walk(last) : false;
    }
    return walk(document);
  }, [selector, scopeSelector || ""] as const).catch(() => false);
}

interface ExtractedReply {
  fullText: string;
  codeBlocks: { lang: string; code: string }[];
}

/**
 * Đọc câu trả lời mới nhất từ DOM của trang web AI (Gemini / ChatGPT), chuyển HTML (tiêu đề, danh sách, bảng, in đậm, link)
 * sang Markdown sạch và tách riêng các thẻ code-block/pre để không dính nhãn UI hay bị mất định dạng.
 */
export async function extractReplyMarkdown(
  page: Page,
  opts: {
    rootSelector: string;
    fallbackRootSelector?: string;
    minRootCount?: number;
    contentSelector?: string;
    requireContentWhenMatchedRoot?: boolean;
    stripSelector: string;
  },
): Promise<ExtractedReply> {
  return page.evaluate((cfg) => {
    const empty = { fullText: "", codeBlocks: [] as { lang: string; code: string }[] };
    const roots = [...document.querySelectorAll(cfg.rootSelector)];
    let root: Element | undefined;
    let matchedPrimary = false;
    if (roots.length > (cfg.minRootCount || 0)) {
      root = roots.at(-1);
      matchedPrimary = true;
    } else if (!cfg.minRootCount && cfg.fallbackRootSelector) {
      root = [...document.querySelectorAll(cfg.fallbackRootSelector)].at(-1);
    }
    if (!root) return empty;

    const walk = (node: ParentNode, selector: string): Element[] => {
      const found: Element[] = [...node.querySelectorAll(selector)];
      for (const el of node.querySelectorAll("*")) {
        if (el.shadowRoot) found.push(...walk(el.shadowRoot, selector));
      }
      return found;
    };

    let target: Element | null = null;
    if (cfg.contentSelector) {
      for (const sel of cfg.contentSelector.split(",").map((s) => s.trim()).filter(Boolean)) {
        const hit = walk(root, sel).at(-1);
        if (hit) { target = hit; break; }
      }
    }
    if (!target) {
      if (matchedPrimary && cfg.requireContentWhenMatchedRoot) {
        // Khi Gemini mới hiện khung trạng thái ("Đang tìm kiếm trên web" / suy nghĩ) mà chưa có <message-content>,
        // chỉ chấp nhận nếu đã có thẻ code-block thực sự ngoài khu vực suy nghĩ.
        const hasRealCode = walk(root, "code-block, pre").some((el) => !el.closest("model-thoughts, thought-chunk, .thoughts-container"));
        if (!hasRealCode) return empty;
      }
      target = root;
    }

    const codeNodes = walk(target, "code-block, pre");
    const seenPre = new Set<Element>();
    const codeBlocks: { lang: string; code: string }[] = [];

    for (const el of codeNodes) {
      if (el.closest("model-thoughts, thought-chunk, .thoughts-container")) continue;
      if (el.tagName.toLowerCase() === "pre" && el.closest("code-block")) continue;
      const pre = el.tagName.toLowerCase() === "pre" ? el : el.querySelector("pre");
      if (pre && seenPre.has(pre)) continue;
      if (pre) seenPre.add(pre);

      const codeEl =
        el.querySelector('code[data-test-id="code-content"]') ||
        el.querySelector("pre code") ||
        el.querySelector("code") ||
        pre ||
        el;
      const code = (codeEl?.textContent || "").trim();
      if (!code) continue;

      let lang = "";
      const headerEl = el.querySelector('.code-block-decoration span, .code-block-decoration, [data-test-id="code-block-header"], .header span');
      const headerText = (headerEl?.textContent || "").trim().split(/\s+/)[0] || "";
      if (/^[a-z0-9+#._-]{1,20}$/i.test(headerText)) lang = headerText.toLowerCase();
      if (!lang) {
        const cls = codeEl?.className || "";
        const m = /language-([a-z0-9_-]+)/i.exec(String(cls));
        if (m) lang = m[1].toLowerCase();
      }
      codeBlocks.push({ lang, code });
    }

    const clone = target.cloneNode(true) as HTMLElement;
    for (const rm of clone.querySelectorAll(cfg.stripSelector)) rm.remove();

    const cleanHref = (rawHref: string): string => {
      try {
        const u = new URL(rawHref, window.location.href);
        if (!/^https?:$/.test(u.protocol)) return "";
        if (/(^|\.)google\.com$/i.test(u.hostname) && u.pathname === "/url") {
          const unwrapped = u.searchParams.get("q") || u.searchParams.get("url") || "";
          if (/^https?:\/\//i.test(unwrapped)) return unwrapped;
        }
        if (/vertexaisearch\.cloud\.google\.com|gemini\.google\.com/i.test(u.hostname)) return "";
        if (/(^|\.)google\.com$/i.test(u.hostname) && u.pathname.startsWith("/search")) return "";
        return u.href;
      } catch {
        return "";
      }
    };

    const serialize = (node: Node, listDepth = 0): string => {
      if (node.nodeType === Node.TEXT_NODE) {
        return (node.textContent || "").replace(/\u00a0/g, " ").replace(/[ \t\r\n]+/g, " ");
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return "";
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      if (tag === "br") return "\n";
      if (tag === "hr") return "\n\n---\n\n";

      const childrenText = (depth = listDepth) =>
        [...el.childNodes].map((child) => serialize(child, depth)).join("");

      if (/^h[1-6]$/.test(tag)) {
        const level = Math.min(4, Number(tag[1]));
        const inner = childrenText().replace(/\s+/g, " ").trim();
        return inner ? `\n\n${"#".repeat(level)} ${inner}\n\n` : "";
      }

      if (tag === "strong" || tag === "b") {
        const raw = childrenText();
        const inner = raw.trim();
        if (!inner) return "";
        const lead = /^\s/.test(raw) ? " " : "";
        const trail = /\s$/.test(raw) ? " " : "";
        return `${lead}**${inner}**${trail}`;
      }

      if (tag === "code") {
        const inner = (el.textContent || "").trim();
        return inner ? `\`${inner}\`` : "";
      }

      if (tag === "a") {
        const label = childrenText().replace(/\s+/g, " ").trim();
        const href = cleanHref(el.getAttribute("href") || "");
        if (!href) return label;
        if (!label || href.includes(label) || label.includes(href)) return href;
        return `[${label}](${href})`;
      }

      if (tag === "ul" || tag === "ol") {
        const items = [...el.children].filter((c) => c.tagName.toLowerCase() === "li");
        if (!items.length) return childrenText();
        const indent = "  ".repeat(listDepth);
        const lines: string[] = [];
        items.forEach((li, idx) => {
          const prefix = tag === "ol" ? `${idx + 1}. ` : "- ";
          const text = serialize(li, listDepth + 1).trim();
          if (!text) return;
          const [first, ...rest] = text.split("\n");
          lines.push(`${indent}${prefix}${first}`);
          for (const r of rest) {
            if (r.trim()) lines.push(r.startsWith("  ") ? r : `${indent}  ${r}`);
          }
        });
        return lines.length ? `\n\n${lines.join("\n")}\n\n` : "";
      }

      if (tag === "li") {
        return childrenText().replace(/\n{2,}/g, "\n").trim();
      }

      if (tag === "table") {
        const trs = [...el.querySelectorAll("tr")];
        const rows = trs
          .map((tr) =>
            [...tr.children]
              .filter((c) => {
                const t = c.tagName.toLowerCase();
                return t === "th" || t === "td";
              })
              .map((cell) => serialize(cell).replace(/\s+/g, " ").replace(/\|/g, "\\|").trim()),
          )
          .filter((r) => r.length > 0 && r.some((cell) => cell.length > 0));
        if (!rows.length) return "";
        const cols = Math.max(...rows.map((r) => r.length));
        const pad = (r: string[]) => Array.from({ length: cols }, (_, i) => r[i] || "");
        const header = `| ${pad(rows[0]).join(" | ")} |`;
        const sep = `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`;
        const body = rows.slice(1).map((r) => `| ${pad(r).join(" | ")} |`);
        return `\n\n${[header, sep, ...body].join("\n")}\n\n`;
      }

      if (tag === "blockquote") {
        const inner = childrenText().trim();
        return inner ? `\n\n${inner.split("\n").map((l) => `> ${l}`).join("\n")}\n\n` : "";
      }

      if (tag === "p" || tag === "section" || tag === "article") {
        const inner = childrenText().trim();
        return inner ? `\n\n${inner}\n\n` : "";
      }

      if (tag === "div") {
        const inner = childrenText().trim();
        return inner ? `\n${inner}\n` : "";
      }

      return childrenText();
    };

    const fullText = serialize(clone)
      .split("\n")
      .map((line) => {
        const rightTrimmed = line.replace(/[ \t]+$/g, "");
        if (/^[ \t]{2,}(?:[-*]|\d+\.)\s/.test(rightTrimmed)) {
          return rightTrimmed.replace(/^[ \t]+/, (m) => "  ".repeat(Math.min(3, Math.floor(m.length / 2))));
        }
        return rightTrimmed.trimStart();
      })
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    return { fullText, codeBlocks };
  }, opts);
}

/** Banner/hộp thoại báo lỗi của trang; KHÔNG đọc thân trang vì ở đó có chính bài đăng và phản hồi của AI. */
const NOTICES = '[role="alert"], [role="dialog"], [data-testid*="error" i], [data-testid*="rate" i]';

/** Ném RateLimitError nếu tiêu đề hoặc banner báo giới hạn/chặn, Error nếu chưa đăng nhập. */
export async function assertUsable(page: Page, { blocked, loggedOut, name }: { blocked: RegExp; loggedOut: RegExp; name: string }): Promise<void> {
  if (loggedOut.test(page.url())) throw new Error(`chưa đăng nhập ${name} (cookie hết hạn)`);
  const notices = await page.locator(NOTICES).allInnerTexts().catch(() => [] as string[]);
  if (blocked.test([await page.title().catch(() => ""), ...notices].join(" | "))) throw new RateLimitError(`${name} đang chặn hoặc giới hạn tốc độ`);
}

export { waitMedia, extractImageViaCanvas, downloadMedia } from "./media.js";
