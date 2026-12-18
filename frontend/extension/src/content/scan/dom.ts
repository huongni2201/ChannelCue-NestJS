import { allPhones, intentScore } from "../../shared/lead-text.ts";

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const norm = (s: unknown) =>
  String(s || "")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export function absolutize(href: string | null) {
  if (!href) return null;
  try {
    return new URL(href, location.origin).toString();
  } catch {
    return null;
  }
}

/** Link vĩnh viễn của một bài viết (ít phụ thuộc class nhất). */
export function findPermalink(root: Element) {
  const sels = [
    'a[href*="/posts/"]',
    'a[href*="/permalink/"]',
    'a[href*="story_fbid="]',
    'a[href*="/photo/"]',
  ];
  for (const sel of sels) {
    for (const a of root.querySelectorAll<HTMLElement>(sel)) {
      const url = absolutize(a.getAttribute("href"));
      if (!url) continue;
      if (/\/groups\/\d+\/(posts|permalink)\//.test(url) || /story_fbid=/.test(url) || /\/permalink\.php/.test(url)) {
        return url.split("&__cft__")[0].split("&__tn__")[0];
      }
    }
  }
  return null;
}

/** Tên tác giả: ưu tiên tiêu đề bài, loại bỏ đuôi "· Theo dõi". */
export function findAuthor(root: Element) {
  const sels = [
    'h2 a[role="link"]',
    'h3 a[role="link"]',
    'h4 a[role="link"]',
    'h2 a',
    'h3 a',
    'strong a[role="link"]',
    'a[role="link"][href*="/user/"]',
    'a[role="link"][href*="/profile.php"]',
    'a[href*="/groups/"][role="link"]',
  ];
  for (const sel of sels) {
    const a = root.querySelector(sel);
    const name = norm(a?.textContent);
    if (name && name.length >= 2 && name.length <= 80 && !/^(Theo dõi|Follow|Tham gia|Join)$/i.test(name)) {
      return name;
    }
  }
  return "";
}

/** Toàn bộ text hiển thị của khối (bài hoặc bình luận). */
export function blockText(root: Element, { max = 4000 }: any = {}) {
  const parts = [];
  const seen = new Set();
  const sels = [
    '[data-ad-preview="message"]',
    '[data-ad-comet-preview="message"]',
    'div[dir="auto"]',
    'span[dir="auto"]',
  ];
  for (const sel of sels) {
    for (const el of root.querySelectorAll<HTMLElement>(sel)) {
      const t = norm(el.innerText || el.textContent);
      if (!t || t.length < 2) continue;
      if (/^(Thích|Trả lời|Chia sẻ|Like|Reply|Share|Xem thêm|See more)$/i.test(t)) continue;
      if (t.length > 3000) continue;
      const key = t.slice(0, 120);
      if (seen.has(key)) continue;
      seen.add(key);
      parts.push(t);
    }
    if (parts.join("\n").length > max) break;
  }
  return norm(parts.join("\n")).slice(0, max);
}

export function blockImages(root: Element) {
  const alts = [];
  for (const img of root.querySelectorAll("img[alt]")) {
    const alt = norm(img.getAttribute("alt"));
    if (alt && alt.length > 8 && !/^https?:/.test(alt)) alts.push(alt.slice(0, 300));
    if (alts.length >= 4) break;
  }
  return alts;
}

/** Các khối bài viết trong feed. */
export function postBlocks({ within = document }: any = {}) {
  const feed = within.querySelector('[role="feed"]');
  const scope = feed || within;
  let arts = [...scope.querySelectorAll('[role="article"]')];
  if (!arts.length) {
    // Fallback: các con trực tiếp của feed
    arts = [...scope.children].filter((el) => el.querySelector('[dir="auto"]'));
  }
  // Bỏ khối bình luận lồng nhau: article nằm trong article khác đã có.
  const top = arts.filter((a) => !arts.some((b) => b !== a && b.contains(a)));
  return top;
}

export function readPostEl(el: HTMLElement, idx: number) {
  const text = blockText(el);
  const phones = allPhones(`${text} ${blockImages(el).join(" ")}`);
  const { buy, sell, kind } = intentScore(text);
  return {
    idx,
    author: findAuthor(el),
    text,
    postUrl: findPermalink(el),
    images: blockImages(el),
    phones,
    intent: kind,
    buyHits: buy,
    sellHits: sell,
  };
}
