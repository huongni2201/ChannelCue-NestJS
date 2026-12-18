import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { browserExecutable } from '../social/accounts/profiles.js';

export interface ProductInfo {
  url: string;
  title: string;
  price: number | null;
  currency: string;
  description: string;
  images: string[];
  rating: number | null;
  reviewCount: number | null;
}

export const PRODUCT_HOSTS: string[] = [
  'shopee.vn',
  's.shopee.vn',
  'shp.ee',
  'tiktok.com',
  'vt.tiktok.com',
  'lazada.vn',
  'tiki.vn',
];

const INVALID_URL_MSG = 'Chỉ nhận link Shopee, TikTok Shop, Lazada, Tiki';
const EMPTY_PRODUCT_MSG = 'Không đọc được trang sản phẩm, hãy tải ảnh lên tay';
const MAX_PRODUCT_IMAGES = 6;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function badUrlError(): Error {
  return Object.assign(new Error(INVALID_URL_MSG), { status: 400 });
}

export function assertProductUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(String(raw || '').trim());
  } catch {
    throw badUrlError();
  }
  if (u.protocol !== 'https:' || u.username || u.password) throw badUrlError();
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || net.isIP(host)) throw badUrlError();
  if (!PRODUCT_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) {
    throw badUrlError();
  }
  return u;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

export function isPrivateIp(rawIp: string): boolean {
  const ip = String(rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const family = net.isIP(ip);
  if (family === 4) return isPrivateIpv4(ip);
  if (family === 6) {
    if (ip === '::' || ip === '::1') return true;
    const mappedV4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
    if (mappedV4) return isPrivateIpv4(mappedV4[1]);
    const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1], 16);
      const lo = parseInt(mappedHex[2], 16);
      return isPrivateIpv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
    }
    const firstHextet = parseInt(ip.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
    if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    return false;
  }
  return true;
}

export async function assertPublicHost(hostname: string): Promise<void> {
  const host = String(hostname || '').trim().replace(/^\[|\]$/g, '');
  if (!host) throw badUrlError();
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw badUrlError();
    return;
  }
  const resolved = await dns.lookup(host, { all: true });
  if (!resolved.length || resolved.some((entry) => isPrivateIp(entry.address))) {
    throw badUrlError();
  }
}

function decodeHtml(raw: string): string {
  return raw
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .trim();
}

function parseNumber(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val !== 'string') return null;
  const cleaned = val.trim().replace(/[^\d.,-]/g, '');
  if (!cleaned) return null;
  let normalized = cleaned;
  if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) normalized = cleaned.replace(/\./g, '');
  else if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) normalized = cleaned.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(cleaned)) normalized = cleaned.replace(',', '.');
  else normalized = cleaned.replace(/,/g, '');
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function hasProductType(node: unknown): boolean {
  if (!node || typeof node !== 'object') return false;
  const t = (node as Record<string, unknown>)['@type'];
  if (typeof t === 'string') return t.toLowerCase() === 'product';
  if (Array.isArray(t)) return t.some((x) => typeof x === 'string' && x.toLowerCase() === 'product');
  return false;
}

function findProductJsonLd(node: unknown): Record<string, any> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findProductJsonLd(item);
      if (found) return found;
    }
    return null;
  }
  const obj = node as Record<string, any>;
  if (hasProductType(obj)) return obj;
  if (Array.isArray(obj['@graph'])) {
    const found = findProductJsonLd(obj['@graph']);
    if (found) return found;
  }
  return null;
}

function extractImageUrls(raw: unknown): string[] {
  if (!raw) return [];
  if (typeof raw === 'string') return [raw];
  if (Array.isArray(raw)) return raw.flatMap((item) => extractImageUrls(item));
  if (typeof raw === 'object') {
    const o = raw as Record<string, unknown>;
    if (typeof o.url === 'string') return [o.url];
    if (typeof o.contentUrl === 'string') return [o.contentUrl];
  }
  return [];
}

function extractMetaTags(html: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const metaRe = /<meta\b[^>]*>/gi;
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const m of html.matchAll(metaRe)) {
    const tag = m[0];
    let key = '';
    let content = '';
    for (const a of tag.matchAll(attrRe)) {
      const name = a[1].toLowerCase();
      const value = a[2] ?? a[3] ?? a[4] ?? '';
      if (name === 'property' || name === 'name') key = value.toLowerCase().trim();
      else if (name === 'content') content = decodeHtml(value);
    }
    if (key && content) {
      const list = map.get(key) || [];
      list.push(content);
      map.set(key, list);
    }
  }
  return map;
}

function normalizeImages(candidates: string[], baseUrl: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidates) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) continue;
    try {
      const resolved = new URL(trimmed, baseUrl);
      if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') continue;
      if (seen.has(resolved.href)) continue;
      seen.add(resolved.href);
      out.push(resolved.href);
      if (out.length >= MAX_PRODUCT_IMAGES) break;
    } catch { /* ignore invalid image URL */ }
  }
  return out;
}

export function parseProductHtml(html: string, url: string): ProductInfo {
  const source = String(html || '');
  let ldProduct: Record<string, any> | null = null;
  const scriptRe = /<script\b[^>]*type\s*=\s*(?:"application\/ld\+json"|'application\/ld\+json'|application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of source.matchAll(scriptRe)) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const found = findProductJsonLd(parsed);
      if (found) { ldProduct = found; break; }
    } catch { /* ignore malformed json-ld */ }
  }

  const metas = extractMetaTags(source);
  const firstMeta = (...keys: string[]) => {
    for (const k of keys) {
      const v = metas.get(k)?.[0];
      if (v) return v;
    }
    return '';
  };

  const titleTagMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(source);
  const htmlTitle = titleTagMatch ? decodeHtml(titleTagMatch[1].replace(/\s+/g, ' ')) : '';

  let title = '';
  let description = '';
  let price: number | null = null;
  let currency = '';
  let rawImages: string[] = [];
  let rating: number | null = null;
  let reviewCount: number | null = null;

  if (ldProduct) {
    if (typeof ldProduct.name === 'string') title = decodeHtml(ldProduct.name);
    if (typeof ldProduct.description === 'string') description = decodeHtml(ldProduct.description);
    rawImages = extractImageUrls(ldProduct.image);

    const offersRaw = Array.isArray(ldProduct.offers) ? ldProduct.offers[0] : ldProduct.offers;
    if (offersRaw && typeof offersRaw === 'object') {
      price = parseNumber(offersRaw.price ?? offersRaw.lowPrice ?? offersRaw.highPrice);
      if (typeof offersRaw.priceCurrency === 'string') currency = offersRaw.priceCurrency.trim().toUpperCase();
    }

    const agg = ldProduct.aggregateRating;
    if (agg && typeof agg === 'object') {
      rating = parseNumber(agg.ratingValue);
      reviewCount = parseNumber(agg.reviewCount ?? agg.ratingCount);
    }
  }

  if (!title) title = firstMeta('og:title') || htmlTitle;
  if (!description) description = firstMeta('og:description', 'description');
  if (price === null) price = parseNumber(firstMeta('product:price:amount', 'og:price:amount'));
  if (!currency) currency = (firstMeta('product:price:currency', 'og:price:currency') || 'VND').toUpperCase();
  if (!rawImages.length) {
    rawImages = [...(metas.get('og:image') || []), ...(metas.get('og:image:secure_url') || [])];
  }

  return {
    url,
    title: title.trim(),
    price,
    currency,
    description: description.trim(),
    images: normalizeImages(rawImages, url),
    rating,
    reviewCount,
  };
}

export function assertProductHasTitle(info: ProductInfo): ProductInfo {
  if (!info.title.trim()) {
    throw Object.assign(new Error(EMPTY_PRODUCT_MSG), { status: 422 });
  }
  return info;
}

export async function fetchProductInfo(url: string): Promise<ProductInfo> {
  const initial = assertProductUrl(url);
  await assertPublicHost(initial.hostname);
  const browser = await chromium.launch({ executablePath: browserExecutable(), headless: true });
  try {
    const page = await browser.newPage();
    let blockedRedirectError: Error | null = null;
    await page.route('**/*', async (route) => {
      if (route.request().isNavigationRequest() && route.request().frame() === page.mainFrame()) {
        try {
          const next = assertProductUrl(route.request().url());
          await assertPublicHost(next.hostname);
        } catch (err) {
          blockedRedirectError = err instanceof Error ? err : badUrlError();
          await route.abort('blockedbyclient');
          return;
        }
      }
      await route.continue();
    });
    try {
      await page.goto(initial.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    } catch (err) {
      if (blockedRedirectError) throw blockedRedirectError;
      throw err;
    }
    if (blockedRedirectError) throw blockedRedirectError;
    const finalUrl = assertProductUrl(page.url());
    await assertPublicHost(finalUrl.hostname);
    const html = await page.content();
    return assertProductHasTitle(parseProductHtml(html, finalUrl.href));
  } finally {
    await browser.close().catch(() => {});
  }
}

function imageExtFromContentType(contentType: string): string | null {
  const mime = contentType.split(';')[0].trim().toLowerCase();
  if (!mime.startsWith('image/')) return null;
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  return 'jpg';
}

export async function downloadProductImages(images: string[], dir: string): Promise<string[]> {
  const saved: string[] = [];
  for (const raw of images.slice(0, MAX_PRODUCT_IMAGES)) {
    try {
      const imgUrl = new URL(raw);
      if (imgUrl.protocol !== 'https:' || imgUrl.username || imgUrl.password) continue;
      await assertPublicHost(imgUrl.hostname);
      const res = await fetch(imgUrl.href, { redirect: 'error', signal: AbortSignal.timeout(15_000) });
      if (!res.ok) continue;
      const ext = imageExtFromContentType(res.headers.get('content-type') || '');
      if (!ext) continue;
      const declaredLen = Number(res.headers.get('content-length') || '0');
      if (declaredLen > MAX_IMAGE_BYTES) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (!buf.length || buf.length > MAX_IMAGE_BYTES) continue;
      const fileName = `ref-${saved.length}.${ext}`;
      fs.writeFileSync(path.join(dir, fileName), buf);
      saved.push(fileName);
    } catch { /* bỏ qua ảnh lỗi, giữ các ảnh còn lại */ }
  }
  return saved;
}
