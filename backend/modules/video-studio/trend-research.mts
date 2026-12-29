// Nghiên cứu thị trường bằng AI trình duyệt (ChatGPT, Gemini, Muse...) cấu hình trong Cài đặt — không dùng API.

import type { SocialTask } from '../../../shared/ai-inspector.js';
import type { ResearchDirection, ResearchVideo } from '../../../shared/research.js';

const RESEARCH_TIMEOUT_MS = 300_000;

type Log = (message: string) => void;

interface WebChatStatus {
  ready: boolean;
  provider: string;
  providerLabel?: string;
  accountLabel?: string;
  problem: string;
  providers?: { id: string; label: string }[];
}

interface WebChatMediaResult {
  buf: Buffer;
  type: string;
  provider: string;
}

export interface WebChatBridge {
  ask(prompt: string, opts?: { timeoutMs?: number; files?: string[]; task?: SocialTask }): Promise<{ text: string; provider: string }>;
  status(): WebChatStatus;
  canEditVideo?(): boolean;
  editVideo?: VideoEditor;
  canWatchVideo?(): boolean;
  watchVideo?: VideoWatcher;
  makeMedia?(kind: 'image' | 'video', prompt: string, opts?: { files?: string[] }): Promise<WebChatMediaResult>;
  mediaStatus?(): WebChatStatus;
  videoStatus?(): WebChatStatus;
}

let webChatBridge: WebChatBridge | null = null;

/** video-studio.module.mts gắn cầu nối khi khởi động và tháo khi dừng. */
export type VideoEditor = (inputs: string[], output: string, prompt: string, opts?: { signal?: AbortSignal }) => Promise<void>;

/** Trình dựng video bằng AI, null khi máy chưa có. */
export function getVideoEditor(): VideoEditor | null {
  return webChatBridge?.canEditVideo?.() ? webChatBridge.editVideo ?? null : null;
}

/** AI xem một video rồi trả lời bằng chữ, không có công cụ nào trên máy: dùng được cho video lạ. */
export type VideoWatcher = (file: string, prompt: string, opts?: { signal?: AbortSignal }) => Promise<string>;

export function getVideoWatcher(): VideoWatcher | null {
  return webChatBridge?.canWatchVideo?.() ? webChatBridge.watchVideo ?? null : null;
}

export function setWebChatBridge(bridge: WebChatBridge | null) {
  webChatBridge = bridge;
}

export function getWebChatStatus(): WebChatStatus {
  if (!webChatBridge) {
    return {
      ready: false,
      provider: '',
      providerLabel: '',
      accountLabel: '',
      problem: 'Chưa kết nối cài đặt AI trình duyệt (hãy mở Video Studio từ ChannelCue Dashboard và chọn nhà cung cấp AI ở Cài đặt)',
    };
  }
  return webChatBridge.status();
}

export function getWebMediaStatus(): WebChatStatus {
  if (!webChatBridge) {
    return {
      ready: false,
      provider: '',
      providerLabel: '',
      accountLabel: '',
      problem: 'Chưa kết nối cài đặt AI trình duyệt (hãy mở Video Studio từ ChannelCue Dashboard và chọn AI tạo ảnh ở Cài đặt)',
    };
  }
  if (typeof webChatBridge.mediaStatus === 'function') return webChatBridge.mediaStatus();
  if (typeof webChatBridge.makeMedia === 'function') return webChatBridge.status();
  return {
    ready: false,
    provider: '',
    providerLabel: '',
    accountLabel: '',
    problem: 'Cầu nối AI trình duyệt chưa bật tính năng tạo ảnh',
  };
}

export function getWebVideoStatus(): WebChatStatus {
  if (!webChatBridge) {
    return {
      ready: false,
      provider: '',
      providerLabel: '',
      accountLabel: '',
      problem: 'Chưa kết nối cài đặt AI trình duyệt (hãy mở Video Studio từ ChannelCue Dashboard và chọn AI tạo video ở Cài đặt)',
    };
  }
  if (typeof webChatBridge.videoStatus === 'function') return webChatBridge.videoStatus();
  if (typeof webChatBridge.mediaStatus === 'function') return webChatBridge.mediaStatus();
  if (typeof webChatBridge.makeMedia === 'function') return webChatBridge.status();
  return {
    ready: false,
    provider: '',
    providerLabel: '',
    accountLabel: '',
    problem: 'Cầu nối AI trình duyệt chưa bật tính năng tạo video',
  };
}

export async function askWebChatPrompt(prompt: string, opts?: { timeoutMs?: number; files?: string[] }): Promise<{ text: string; provider: string } | null> {
  if (!webChatBridge || !webChatBridge.status().ready) return null;
  return webChatBridge.ask(prompt, opts);
}

export async function makeWebChatMedia(kind: 'image' | 'video', prompt: string, opts?: { files?: string[] }): Promise<WebChatMediaResult> {
  const status = kind === 'video' ? getWebVideoStatus() : getWebMediaStatus();
  if (!webChatBridge || typeof webChatBridge.makeMedia !== 'function' || !status.ready) {
    throw Object.assign(
      new Error(status.problem || `Chưa cấu hình AI trình duyệt ở Cài đặt để tạo ${kind === 'video' ? 'video' : 'ảnh'}`),
      { status: 400 },
    );
  }
  return webChatBridge.makeMedia(kind, prompt, opts);
}

export const PLATFORMS: Record<string, string> = {
  tiktok: 'TikTok',
  youtube: 'YouTube',
  instagram: 'Instagram Reels',
  douyin: 'Douyin (Trung Quốc)',
  kuaishou: 'Kuaishou (Trung Quốc)',
  xiaohongshu: 'Xiaohongshu',
};

const MODE_LABELS: Record<ResearchDirection, string> = {
  top: 'Theo top (video nhiều lượt xem nhất ngành trong khung thời gian)',
  trend: 'Theo trend (video mới đăng đang lên nhanh nhất)',
  document: 'Từ tài liệu doanh nghiệp (bám sát sản phẩm/lợi thế doanh nghiệp cung cấp)',
};

const LENGTH_LABELS: Record<string, string> = {
  all: 'Mọi độ dài',
  short: 'Dưới 1 phút',
  medium: '1–3 phút',
  length: 'Trên 3 phút',
};

const toNumber = (x: unknown) => {
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

function withViewsPerHour(b: Omit<ResearchVideo, 'viewsPerHour' | 'image'> & { image?: string }): ResearchVideo {
  const hoursSince = b.date ? Math.max(1, (Date.now() - b.date) / 3.6e6) : 0;
  return {
    image: '',
    ...b,
    viewsPerHour: b.views == null ? null : hoursSince && b.views ? Math.round(b.views / hoursSince) : 0,
  };
}

function parseViewCount(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
  const text = String(value).trim();
  if (!text) return null;
  const compact = /^([\d]+(?:[.,]\d+)?)\s*([kmb]\b|tr|triệu|nghìn|ngàn|万|亿)/i.exec(text);
  if (compact) {
    const mult: Record<string, number> = {
      k: 1e3,
      nghìn: 1e3,
      ngàn: 1e3,
      m: 1e6,
      tr: 1e6,
      triệu: 1e6,
      b: 1e9,
      万: 1e4,
      亿: 1e8,
    };
    return Math.round(Number(compact[1].replace(',', '.')) * (mult[compact[2].toLowerCase()] || 1));
  }
  const digits = /^[\d,.\s]+/.exec(text)?.[0].replace(/\D/g, '');
  return digits ? Number(digits) : null;
}

function parseLength(x: unknown): number | null {
  if (typeof x === 'number') return Number.isFinite(x) && x > 0 ? Math.round(x) : null;
  const s = String(x || '').trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s) || null;
  const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(s);
  return m ? (m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2]) : null;
}

function parseDateMs(x: unknown): number | null {
  if (typeof x === 'number' && Number.isFinite(x) && x > 0) return x < 1e11 ? x * 1000 : x;
  if (typeof x !== 'string' || !x.trim()) return null;
  const ms = Date.parse(x.trim());
  return Number.isFinite(ms) ? ms : null;
}

function inferPlatform(rawPlatform: unknown, link: string): string {
  const key = String(rawPlatform || '').trim().toLowerCase();
  if (Object.hasOwn(PLATFORMS, key)) return key;
  try {
    const host = new URL(link).hostname.toLowerCase();
    if (host.includes('tiktok.com')) return 'tiktok';
    if (host.includes('youtube.com') || host.includes('youtu.be')) return 'youtube';
    if (host.includes('instagram.com')) return 'instagram';
    if (host.includes('douyin.com') || host.includes('iesdouyin.com')) return 'douyin';
    if (host.includes('kuaishou.com')) return 'kuaishou';
    if (host.includes('xiaohongshu.com') || host.includes('xhslink.')) return 'xiaohongshu';
  } catch { /* fallback below */ }
  return 'tiktok';
}

const platformsOf = (schedule: any) => {
  const n = (Array.isArray(schedule.platform) ? schedule.platform : []).filter((x: string) => Object.hasOwn(PLATFORMS, x));
  return n.length ? n : Object.keys(PLATFORMS);
};

export function buildResearchPrompt(schedule: any): string {
  const platforms = platformsOf(schedule);
  const platformList = platforms.map((p: string) => `${PLATFORMS[p]} (${p})`).join(', ');
  const mode = MODE_LABELS[(schedule.direction || 'top') as ResearchDirection] || MODE_LABELS.top;
  const length = LENGTH_LABELS[schedule.duration || 'all'] || LENGTH_LABELS.all;
  const days = Number(schedule.frame) || 90;

  return [
    'Bạn là trưởng phòng nghiên cứu thị trường & nội dung video ngắn cho doanh nghiệp Việt Nam.',
    'Hãy sử dụng khả năng tìm kiếm web (nếu có) và kiến thức thị trường cập nhật để nghiên cứu toàn diện theo yêu cầu bên dưới. Không bịa đặt đường link hay số liệu; nếu không có số liệu lượt xem chính xác thì ghi "chưa có dữ liệu".',
    '',
    '=== YÊU CẦU NGHIÊN CỨU ===',
    `- Ngành / sản phẩm: ${schedule.keywords}`,
    `- Khu vực: ${schedule.region || 'Việt Nam (Toàn quốc)'}`,
    `- Đối thủ đã biết: ${schedule.competitors || 'chưa rõ (hãy liệt kê các đối thủ nổi bật trên thị trường)'}`,
    schedule.brand
      ? `- Thương hiệu của người đọc: ${schedule.brand} (KHÔNG xếp vào đối thủ; nếu nhắc tới thì gọi là "bạn")`
      : '',
    `- Chế độ nghiên cứu: ${mode}`,
    `- Khung thời gian đăng video: ${days} ngày qua`,
    `- Độ dài video ưu tiên: ${length}`,
    `- Nền tảng mục tiêu: ${platformList}`,
    schedule.documents
      ? `\nTÀI LIỆU DOANH NGHIỆP (dùng cho Đề xuất hành động và Hướng tiếp cận, ghi "(theo tài liệu của bạn)"):\n${String(schedule.documents).slice(0, 6000)}`
      : '',
    '',
    '=== ĐỊNH DẠNG ĐẦU RA BẮT BUỘC ===',
    '1. Viết báo cáo bằng tiếng Việt, đúng các tiêu đề markdown cấp 2 sau (không hỏi lại, không thêm lời chào dài dòng):',
    '## Tóm tắt',
    '(3-5 gạch đầu dòng quan trọng nhất)',
    '## Xu hướng đang lên',
    '## Đối thủ & thương hiệu',
    '## Khách hàng than gì',
    '(liệt kê rõ các nỗi đau, thắc mắc, rào cản khách hay bình luận)',
    '## Video top đúng ngách',
    '(bảng 5-10 dòng: Video [n] | Nền tảng | Lượt xem | Đánh vào nỗi đau nào | Vì sao chạy — chỉ lấy video/chủ đề đúng ngách; nếu bạn có liệt kê link thật ở khối JSON bên dưới thì đánh số [1], [2]... trùng thứ tự)',
    '## Chân dung khách hàng',
    '(ai, độ tuổi/nghề nghiệp, nhu cầu, rào cản mua)',
    '## Tệp khách hàng nên nhắm',
    '(2-4 tệp, mỗi tệp một dòng)',
    '## Hướng tiếp cận & từ khoá',
    '(mỗi tệp: kênh, góc nội dung, 3-5 từ khoá/hashtag; riêng nền tảng Trung Quốc kèm từ khoá tiếng Trung giản thể nếu phù hợp)',
    '## Đề xuất hành động',
    '(đánh số theo ưu tiên, việc cụ thể làm trong 7 ngày)',
    '## Rủi ro cần theo dõi',
    '## Gợi ý dựng video',
    '(tối đa 4 dòng: câu mở mới, các cảnh nên quay bằng tư liệu của doanh nghiệp, lời kêu gọi hành động và góc tham khảo)',
    '',
    '2. Cuối câu trả lời, thêm ĐÚNG MỘT khối ```json ... ``` theo cấu trúc sau cho các video tham khảo THẬT mà bạn tìm thấy đường link trực tiếp (CHỈ đưa link thật tìm được, TUYỆT ĐỐI không tự bịa URL; nếu không tìm được link trực tiếp thì trả {"videos":[]}):',
    '```json',
    '{"videos":[{"title":"Tiêu đề video","channel":"Tên kênh","platform":"tiktok","link":"https://...","views":120000,"likes":4500,"date":"2026-11-01","seconds":45}]}',
    '```',
  ].filter((line) => line !== undefined).join('\n');
}

function normalizeVideos(rawList: unknown): ResearchVideo[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const out: ResearchVideo[] = [];
  for (let i = 0; i < rawList.length && out.length < 30; i++) {
    const item = rawList[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const link = String(item.link || item.url || '').trim();
    if (!/^https?:\/\/[^\s]+$/i.test(link) || !URL.canParse(link)) continue;
    if (seen.has(link)) continue;
    seen.add(link);
    const platform = inferPlatform(item.platform, link);
    const title = String(item.title || item.desc || '').trim().slice(0, 200) || link;
    const channel = String(item.channel || item.author || '').trim().slice(0, 120);
    const image = String(item.image || item.thumbnail || '').trim();
    out.push(withViewsPerHour({
      id: `web-${platform}-${out.length + 1}`,
      platform,
      title,
      channel,
      link,
      date: parseDateMs(item.date ?? item.publishedAt),
      views: parseViewCount(item.views),
      likes: parseViewCount(item.likes),
      comments: toNumber(item.comments),
      seconds: parseLength(item.seconds ?? item.duration),
      image: /^https:\/\//.test(image) ? image : '',
    }));
  }
  return out;
}

const TRANSIENT_AI_LINE_RE = /^(?:(?:đang\s+)?(?:tìm\s+kiếm|tra\s+cứu|nghiên\s+cứu|suy\s+nghĩ|tư\s+duy|phân\s+tích|tổng\s+hợp|xử\s+lý|chuẩn\s+bị|tải|đọc|kiểm\s+tra|tạo(?:\s+(?:câu\s+trả\s+lời|phản\s+hồi|báo\s+cáo|nội\s+dung))?)(?:\s+(?:trên\s+web|trên\s+mạng|thông\s+tin|nguồn|dữ\s+liệu|kết\s+quả|thêm))?|(?:hiển\s+thị|ẩn|xem)\s+quá\s+trình\s+(?:tư\s+duy|suy\s+nghĩ)|quá\s+trình\s+(?:tư\s+duy|suy\s+nghĩ)|(?:đợi|chờ|vui\s+lòng\s+(?:đợi|chờ))(?:\s+một\s+chút|\s+chút)?|(?:searching|browsing)(?:\s+(?:the\s+web|online|for\s+[^\n]{1,80}))?|(?:thinking|reasoning|analyzing|analysing|processing|loading|researching|reading|checking|looking\s+up|working\s+on\s+it|generating(?:\s+(?:a\s+)?response)?)|(?:show|hide)\s+thinking|thought\s+for\s+[^\n]{1,30}|(?:just\s+a\s+(?:sec|second|moment)|one\s+moment|please\s+wait))[\s.…:]*$/i;

function isTransientAiReply(text: string): boolean {
  const cleaned = String(text || '').replace(/\u00a0/g, ' ').trim();
  if (!cleaned) return true;
  if (cleaned.length > 240 || /^#{1,6}\s/m.test(cleaned) || /[{\[]/.test(cleaned)) return false;
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.length > 0 && lines.length <= 4 && lines.every((line) => TRANSIENT_AI_LINE_RE.test(line));
}

function tryParseJsonRelaxed(raw: string): any {
  const cleaned = String(raw || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\u00a0/g, ' ').trim();
  if (!cleaned) return null;
  try { return JSON.parse(cleaned); } catch { /* retry without trailing commas */ }
  try { return JSON.parse(cleaned.replace(/,\s*([}\]])/g, '$1')); } catch { return null; }
}

export function isSupportedVideoUrl(rawUrl: string): boolean {
  if (!URL.canParse(rawUrl)) return false;
  const u = new URL(rawUrl);
  if (!/^https?:$/.test(u.protocol)) return false;
  const host = u.hostname.toLowerCase();
  const p = u.pathname;
  if (host === 'vm.tiktok.com' || host === 'vt.tiktok.com') return p.length > 1;
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) return /\/video\/\d+|\/t\/[A-Za-z0-9]+/i.test(p);
  if (host === 'youtu.be') return p.length > 1;
  if (host === 'youtube.com' || host.endsWith('.youtube.com')) return (p === '/watch' && u.searchParams.has('v')) || /^\/shorts\/[A-Za-z0-9_-]+/i.test(p);
  if (host === 'instagram.com' || host.endsWith('.instagram.com')) return /^\/(?:reel|reels|p)\/[A-Za-z0-9_-]+/i.test(p);
  if (host === 'v.douyin.com') return p.length > 1;
  if (host === 'douyin.com' || host.endsWith('.douyin.com') || host.endsWith('.iesdouyin.com')) return /\/video\/\d+/i.test(p);
  if (host === 'v.kuaishou.com') return p.length > 1;
  if (host === 'kuaishou.com' || host.endsWith('.kuaishou.com')) return /\/short-video\/[A-Za-z0-9_-]+/i.test(p);
  if (host === 'xhslink.com' || host === 'xhslink.cn') return p.length > 1;
  if (host === 'xiaohongshu.com' || host.endsWith('.xiaohongshu.com')) return /^\/(?:explore|discovery\/item)\/[a-f\d]{16,}/i.test(p);
  return false;
}

function extractVideosFromMarkdown(markdown: string): ResearchVideo[] {
  const candidates: { title: string; link: string }[] = [];
  const seen = new Set<string>();
  const add = (link: string, title: string) => {
    const clean = link.replace(/[),.;:!?]+$/, '').trim();
    if (!clean || seen.has(clean) || !isSupportedVideoUrl(clean)) return;
    seen.add(clean);
    candidates.push({ title: title.trim(), link: clean });
  };

  for (const m of markdown.matchAll(/\[([^\]\n]{1,180})\]\((https?:\/\/[^\s)]+)\)/g)) {
    add(m[2], m[1]);
  }
  for (const m of markdown.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
    add(m[0], '');
  }
  return normalizeVideos(candidates);
}

export function parseResearchReply(rawText: string): { videos: ResearchVideo[]; reportMarkdown: string } {
  let text = String(rawText || '').trim();
  let videos: ResearchVideo[] = [];

  const fencedMatches = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (let i = fencedMatches.length - 1; i >= 0; i--) {
    const match = fencedMatches[i];
    const body = (match[1] || '').trim();
    if (!body.startsWith('{') && !body.startsWith('[')) continue;
    const parsed = tryParseJsonRelaxed(body);
    const list = Array.isArray(parsed) ? parsed : parsed?.videos ?? parsed?.items ?? parsed?.videoList;
    if (Array.isArray(list)) {
      videos = normalizeVideos(list);
      text = (text.slice(0, match.index) + text.slice((match.index ?? 0) + match[0].length)).trim();
      // Bỏ tiêu đề phụ thừa ngay trước khối JSON nếu AI tự thêm vào.
      text = text.replace(/\n+(?:#{1,4}\s*)?(?:danh sách\s+)?video\s+tham\s+khảo(?:\s*\(json\))?\s*:?\s*$/i, '').trim();
      break;
    }
  }

  if (!videos.length) {
    // Hỗ trợ thẻ JSON không bọc ``` của Gemini Web: dòng "JSON" theo sau bởi { "videos": [...] } hoặc [...]
    const geminiCardRe = /(?:^|\n)\s*JSON\s*\n\s*([\[{][\s\S]*[\]}])(?:\s*\n\s*(?:sử dụng mã một cách thận trọng\.?|use code with caution\.?))?\s*$/i;
    const cardMatch = geminiCardRe.exec(text);
    if (cardMatch) {
      const parsed = tryParseJsonRelaxed(cardMatch[1].trim());
      const list = Array.isArray(parsed) ? parsed : parsed?.videos ?? parsed?.items ?? parsed?.videoList;
      if (Array.isArray(list)) {
        videos = normalizeVideos(list);
        text = text.slice(0, cardMatch.index).trim();
        text = text.replace(/\n+(?:#{1,4}\s*)?(?:danh sách\s+)?video\s+tham\s+khảo(?:\s*\(json\))?\s*:?\s*$/i, '').trim();
      }
    }
  }

  if (!videos.length && text) {
    videos = extractVideosFromMarkdown(text);
  }

  return { videos, reportMarkdown: text };
}

interface ResearchMarketResult {
  total: number;
  items: ResearchVideo[];
  trending: number;
  query: string[];
  error: string[];
  report: { text: string; comments: number };
  provider: string;
}

/** Chạy nghiên cứu thị trường hoàn toàn qua trình duyệt web chat AI đã cấu hình trong Cài đặt. */
export async function researchMarket(schedule: any, log: Log = () => {}): Promise<ResearchMarketResult> {
  const status = getWebChatStatus();
  if (!webChatBridge || !status.ready) {
    throw new Error(status.problem || 'Chưa cấu hình AI trình duyệt ở Cài đặt');
  }
  const label = status.providerLabel || status.provider;
  log(`Mở trình duyệt AI (${label}) để nghiên cứu "${schedule.keywords}"…`);
  const prompt = buildResearchPrompt(schedule);
  const { text, provider } = await webChatBridge.ask(prompt, { timeoutMs: RESEARCH_TIMEOUT_MS, task: 'video-trend' });
  const { videos, reportMarkdown } = parseResearchReply(text);
  if (!reportMarkdown) throw new Error(`${label} không trả về nội dung báo cáo`);
  if (isTransientAiReply(reportMarkdown)) {
    throw new Error(`${label} mới chỉ trả về trạng thái tạm ("${reportMarkdown.slice(0, 80)}") chưa hoàn tất báo cáo — vui lòng bấm thử lại`);
  }
  log(`Đã nhận báo cáo từ ${label}${videos.length ? ` kèm ${videos.length} video tham khảo` : ''}`);
  return {
    total: videos.length,
    items: videos,
    trending: 0,
    query: [String(schedule.keywords || '').trim()].filter(Boolean),
    error: [],
    report: { text: reportMarkdown, comments: 0 },
    provider: provider,
  };
}

/** Tương thích với luồng lịch tự động: dùng AI trình duyệt để tìm video & rút nỗi đau/góc nội dung. */
