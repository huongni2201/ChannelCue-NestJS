// Nghiên cứu thị trường bằng AI trình duyệt (ChatGPT, Gemini, Muse...) cấu hình trong Cài đặt — không dùng API.
import { api } from './http.mjs';

const DAY_MS = 8.64e7;
const RESEARCH_TIMEOUT_MS = 300_000;

type Log = (message: string) => void;

export interface WebChatStatus {
  ready: boolean;
  provider: string;
  providerLabel?: string;
  accountLabel?: string;
  problem: string;
  providers?: { id: string; label: string }[];
}

export interface WebChatMediaResult {
  buf: Buffer;
  type: string;
  provider: string;
}

export interface WebChatBridge {
  ask(prompt: string, opts?: { timeoutMs?: number; files?: string[] }): Promise<{ text: string; provider: string }>;
  status(): WebChatStatus;
  makeMedia?(kind: 'image' | 'video', prompt: string, opts?: { files?: string[] }): Promise<WebChatMediaResult>;
  mediaStatus?(): WebChatStatus;
  videoStatus?(): WebChatStatus;
}

let webChatBridge: WebChatBridge | null = null;

/** ChannelCue gắn cầu nối web chat AI (src/ai/webchat/run.ts) khi nạp Video Studio. */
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

export interface ResearchVideo {
  id: string;
  nen: string;
  tieuDe: string;
  kenh: string;
  link: string;
  ngay: number | null;
  xem: number | null;
  xemGio: number | null;
  thich: number | null;
  binhLuan: number;
  giay: number | null;
  anh: string;
}

export const PLATFORMS: Record<string, string> = {
  tiktok: 'TikTok',
  youtube: 'YouTube',
  instagram: 'Instagram Reels',
  douyin: 'Douyin (Trung Quốc)',
  kuaishou: 'Kuaishou (Trung Quốc)',
  xiaohongshu: 'Xiaohongshu',
};

const MODE_LABELS: Record<string, string> = {
  top: 'Theo top (video nhiều lượt xem nhất ngành trong khung thời gian)',
  trend: 'Theo trend (video mới đăng 7 ngày qua đang lên nhanh nhất)',
  'tai-lieu': 'Từ tài liệu doanh nghiệp (bám sát sản phẩm/lợi thế doanh nghiệp cung cấp)',
};

const LENGTH_LABELS: Record<string, string> = {
  all: 'Mọi độ dài',
  ngan: 'Dưới 1 phút',
  vua: '1–3 phút',
  dai: 'Trên 3 phút',
};

const toNumber = (x: unknown) => {
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

function withViewsPerHour(b: Omit<ResearchVideo, 'xemGio' | 'anh'> & { anh?: string }): ResearchVideo {
  const hoursSince = b.ngay ? Math.max(1, (Date.now() - b.ngay) / 3.6e6) : 0;
  return {
    anh: '',
    ...b,
    xemGio: b.xem == null ? null : hoursSince && b.xem ? Math.round(b.xem / hoursSince) : 0,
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

export function isXiaohongshuLink(link: string) {
  if (!URL.canParse(link)) return false;
  const url = new URL(link);
  return /^https?:$/.test(url.protocol) && /(^|\.)(xiaohongshu\.com|xhslink\.(com|cn))$/.test(url.hostname);
}

/** Giữ lại cho tính năng tải preview video Xiaohongshu nếu người dùng có cấu hình TIKHUB_API_KEY. */
export async function xiaohongshuVideoUrl(link: string) {
  const key = process.env.TIKHUB_API_KEY?.trim();
  if (!key) throw new Error('Thiếu TIKHUB_API_KEY để tải trực tiếp video Xiaohongshu');
  const noteId = /\/(?:explore|discovery\/item)\/([a-f\d]{24})(?:\/|$)/i.exec(new URL(link).pathname)?.[1];
  const { status, data } = await api.request({
    method: 'GET',
    url: 'https://api.tikhub.io/api/v1/xiaohongshu/app_v2/get_video_note_detail',
    headers: { Authorization: `Bearer ${key}` },
    params: noteId ? { note_id: noteId } : { share_text: link },
    timeout: 60_000,
  });
  if (status >= 300 || data?.code !== 200 || data.data == null) throw new Error(`TikHub lỗi ${status >= 300 ? status : data?.code || status}`);
  const detail = data.data.data ?? data.data;
  const notes = Array.isArray(detail) ? detail : detail.note_list ?? detail.notes ?? detail.items ?? [detail];
  const candidates = notes.flatMap((entry: any) => entry.note_list ?? [entry.note ?? entry]);
  const note = noteId ? candidates.find((item: any) => (item.note_id ?? item.id) === noteId) : candidates.length === 1 ? candidates[0] : undefined;
  const streams = note?.video_info_v2?.media?.stream?.h264 ?? note?.video?.media?.stream?.h264 ?? [];
  const urls = streams.flatMap((stream: any) => [stream.master_url, ...(stream.backup_urls ?? [])]);
  for (const value of urls) {
    if (typeof value !== 'string' || !URL.canParse(value)) continue;
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password || !/(^|\.)xhscdn\.com$/.test(url.hostname)) continue;
    url.protocol = 'https:';
    return url.href;
  }
  throw new Error('Không lấy được link phát cho video Xiaohongshu này');
}

const stripDiacritics = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
const STOPWORDS = new Set(['va', 'cho', 'cua', 'la', 'cac', 'nhung', 'voi', 'the', 'and', 'for', 'of', 'to', 'in', 'a', 'an', 'nao', 'gi', 'co', 'khong', 'nen']);

function keywordScore(b: { tieuDe: string; kenh: string }, keyword: string) {
  if (/[\u3400-\u9fff]/.test(keyword)) return -1;
  const words = stripDiacritics(keyword).split(/[^a-z0-9]+/).filter((t) => t && !STOPWORDS.has(t));
  if (!words.length) return -1;
  const chu = ' ' + stripDiacritics(b.tieuDe + ' ' + b.kenh).replace(/[^a-z0-9]+/g, ' ') + ' ';
  return words.filter((t) => chu.includes(' ' + t + ' ') || (t.length >= 4 && chu.includes(t))).length;
}

export function matchesKeyword(b: { tieuDe: string; kenh: string }, keyword: string) {
  const d = keywordScore(b, keyword);
  return d < 0 || d >= Math.ceil(stripDiacritics(keyword).split(/[^a-z0-9]+/).filter((t) => t && !STOPWORDS.has(t)).length / 2);
}

/** ngan < 60s, vua 60–180s, dai > 180s; bài không rõ độ dài vẫn giữ. */
export const filterByLength = <T extends { giay: number | null }>(videos: T[], d?: string) =>
  (!d || d === 'all' ? videos : videos.filter((b) => b.giay == null || (d === 'ngan' ? b.giay < 60 : d === 'vua' ? b.giay >= 60 && b.giay <= 180 : b.giay > 180)));

export function rank<T extends { ngay: number | null; xem: number | null; xemGio: number | null; thich: number | null }>(videos: T[], huong?: string, khung?: number) {
  const age = (b: T) => (b.ngay ? Date.now() - b.ngay : Infinity);
  const days = huong === 'trend' ? Math.min(7, khung || 7) : khung || 90;
  return sortByViews(videos.filter((b) => age(b) <= days * DAY_MS), huong);
}

const sortByViews = <T extends { xem: number | null; xemGio: number | null; thich: number | null }>(videos: T[], huong?: string) =>
  [...videos].sort((a, b) => {
    if (a.xem == null && b.xem == null) return (b.thich || 0) - (a.thich || 0);
    if (a.xem == null || b.xem == null) return a.xem == null ? 1 : -1;
    return huong === 'trend' ? (b.xemGio || 0) - (a.xemGio || 0) || b.xem - a.xem : b.xem - a.xem;
  });

const platformsOf = (schedule: any) => {
  const n = (Array.isArray(schedule.nen) ? schedule.nen : []).filter((x: string) => Object.hasOwn(PLATFORMS, x));
  return n.length ? n : Object.keys(PLATFORMS);
};

/** Video tự động được chọn phải đúng nền tảng, độ dài và khung ngày đã yêu cầu. Không rõ độ dài/ngày thì vẫn giữ. */
export function pickCandidates<T extends { nen: string; giay: number | null; ngay: number | null; xem: number | null; xemGio: number | null; thich: number | null }>(videos: T[], schedule: any): T[] {
  const platforms = platformsOf(schedule);
  const days = schedule.huong === 'trend' ? Math.min(7, Number(schedule.khung) || 7) : Number(schedule.khung) || 90;
  const inScope = videos.filter((b) => (!schedule.nen?.length || platforms.includes(b.nen)) && (b.ngay == null || Date.now() - b.ngay <= days * DAY_MS));
  return sortByViews(filterByLength(inScope, schedule.doDai), schedule.huong);
}

export function buildResearchPrompt(schedule: any): string {
  const platforms = platformsOf(schedule);
  const platformList = platforms.map((p: string) => `${PLATFORMS[p]} (${p})`).join(', ');
  const mode = MODE_LABELS[schedule.huong || 'top'] || MODE_LABELS.top;
  const length = LENGTH_LABELS[schedule.doDai || 'all'] || LENGTH_LABELS.all;
  const days = Number(schedule.khung) || 90;

  return [
    'Bạn là trưởng phòng nghiên cứu thị trường & nội dung video ngắn cho doanh nghiệp Việt Nam.',
    'Hãy sử dụng khả năng tìm kiếm web (nếu có) và kiến thức thị trường cập nhật để nghiên cứu toàn diện theo yêu cầu bên dưới. Không bịa đặt đường link hay số liệu; nếu không có số liệu lượt xem chính xác thì ghi "chưa có dữ liệu".',
    '',
    '=== YÊU CẦU NGHIÊN CỨU ===',
    `- Ngành / sản phẩm: ${schedule.tuKhoa}`,
    `- Khu vực: ${schedule.khuVuc || 'Việt Nam (Toàn quốc)'}`,
    `- Đối thủ đã biết: ${schedule.doiThu || 'chưa rõ (hãy liệt kê các đối thủ nổi bật trên thị trường)'}`,
    schedule.thuongHieu
      ? `- Thương hiệu của người đọc: ${schedule.thuongHieu} (KHÔNG xếp vào đối thủ; nếu nhắc tới thì gọi là "bạn")`
      : '',
    `- Chế độ nghiên cứu: ${mode}`,
    `- Khung thời gian đăng video: ${days} ngày qua`,
    `- Độ dài video ưu tiên: ${length}`,
    `- Nền tảng mục tiêu: ${platformList}`,
    schedule.taiLieu
      ? `\nTÀI LIỆU DOANH NGHIỆP (dùng cho Đề xuất hành động và Hướng tiếp cận, ghi "(theo tài liệu của bạn)"):\n${String(schedule.taiLieu).slice(0, 6000)}`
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
    '{"videos":[{"tieuDe":"Tiêu đề video","kenh":"Tên kênh","nen":"tiktok","link":"https://...","xem":120000,"thich":4500,"ngay":"2026-11-01","giay":45}]}',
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
    const nen = inferPlatform(item.nen ?? item.platform, link);
    const tieuDe = String(item.tieuDe || item.title || item.desc || '').trim().slice(0, 200) || link;
    const kenh = String(item.kenh || item.channel || item.author || '').trim().slice(0, 120);
    const anh = String(item.anh || item.thumbnail || '').trim();
    out.push(withViewsPerHour({
      id: `web-${nen}-${out.length + 1}`,
      nen,
      tieuDe,
      kenh,
      link,
      ngay: parseDateMs(item.ngay ?? item.date ?? item.publishedAt),
      xem: parseViewCount(item.xem ?? item.views),
      thich: parseViewCount(item.thich ?? item.likes),
      binhLuan: toNumber(item.binhLuan ?? item.comments),
      giay: parseLength(item.giay ?? item.duration),
      anh: /^https:\/\//.test(anh) ? anh : '',
    }));
  }
  return out;
}

const TRANSIENT_AI_LINE_RE = /^(?:(?:đang\s+)?(?:tìm\s+kiếm|tra\s+cứu|nghiên\s+cứu|suy\s+nghĩ|tư\s+duy|phân\s+tích|tổng\s+hợp|xử\s+lý|chuẩn\s+bị|tải|đọc|kiểm\s+tra|tạo(?:\s+(?:câu\s+trả\s+lời|phản\s+hồi|báo\s+cáo|nội\s+dung))?)(?:\s+(?:trên\s+web|trên\s+mạng|thông\s+tin|nguồn|dữ\s+liệu|kết\s+quả|thêm))?|(?:hiển\s+thị|ẩn|xem)\s+quá\s+trình\s+(?:tư\s+duy|suy\s+nghĩ)|quá\s+trình\s+(?:tư\s+duy|suy\s+nghĩ)|(?:đợi|chờ|vui\s+lòng\s+(?:đợi|chờ))(?:\s+một\s+chút|\s+chút)?|(?:searching|browsing)(?:\s+(?:the\s+web|online|for\s+[^\n]{1,80}))?|(?:thinking|reasoning|analyzing|analysing|processing|loading|researching|reading|checking|looking\s+up|working\s+on\s+it|generating(?:\s+(?:a\s+)?response)?)|(?:show|hide)\s+thinking|thought\s+for\s+[^\n]{1,30}|(?:just\s+a\s+(?:sec|second|moment)|one\s+moment|please\s+wait))[\s.…:]*$/i;

export function isTransientAiReply(text: string): boolean {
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

function isSupportedVideoUrl(rawUrl: string): boolean {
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
  const candidates: { tieuDe: string; link: string }[] = [];
  const seen = new Set<string>();
  const add = (link: string, title: string) => {
    const clean = link.replace(/[),.;:!?]+$/, '').trim();
    if (!clean || seen.has(clean) || !isSupportedVideoUrl(clean)) return;
    seen.add(clean);
    candidates.push({ tieuDe: title.trim(), link: clean });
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

function extractSection(markdown: string, headingPattern: RegExp): string {
  const lines = markdown.split('\n');
  let inside = false;
  const collected: string[] = [];
  for (const line of lines) {
    const m = /^##\s+(.*)$/.exec(line.trim());
    if (m) {
      if (inside) break;
      if (headingPattern.test(m[1])) inside = true;
      continue;
    }
    if (inside) collected.push(line);
  }
  return collected.join('\n').trim();
}

export interface ResearchMarketResult {
  tong: number;
  ds: ResearchVideo[];
  noi: number;
  truyVan: string[];
  loi: string[];
  baoCao: { chu: string; binhLuan: number };
  nhaCungCap: string;
}

/** Chạy nghiên cứu thị trường hoàn toàn qua trình duyệt web chat AI đã cấu hình trong Cài đặt. */
export async function researchMarket(schedule: any, log: Log = () => {}): Promise<ResearchMarketResult> {
  const status = getWebChatStatus();
  if (!webChatBridge || !status.ready) {
    throw new Error(status.problem || 'Chưa cấu hình AI trình duyệt ở Cài đặt');
  }
  const label = status.providerLabel || status.provider;
  log(`Mở trình duyệt AI (${label}) để nghiên cứu "${schedule.tuKhoa}"…`);
  const prompt = buildResearchPrompt(schedule);
  const { text, provider } = await webChatBridge.ask(prompt, { timeoutMs: RESEARCH_TIMEOUT_MS });
  const { videos, reportMarkdown } = parseResearchReply(text);
  if (!reportMarkdown) throw new Error(`${label} không trả về nội dung báo cáo`);
  if (isTransientAiReply(reportMarkdown)) {
    throw new Error(`${label} mới chỉ trả về trạng thái tạm ("${reportMarkdown.slice(0, 80)}") chưa hoàn tất báo cáo — vui lòng bấm thử lại`);
  }
  log(`Đã nhận báo cáo từ ${label}${videos.length ? ` kèm ${videos.length} video tham khảo` : ''}`);
  return {
    tong: videos.length,
    ds: videos,
    noi: 0,
    truyVan: [String(schedule.tuKhoa || '').trim()].filter(Boolean),
    loi: [],
    baoCao: { chu: reportMarkdown, binhLuan: 0 },
    nhaCungCap: provider,
  };
}

/** Tương thích với luồng lịch tự động: dùng AI trình duyệt để tìm video & rút nỗi đau/góc nội dung. */
export async function research(schedule: any, _apiKey: string, usedIds: Set<unknown>, log: Log = () => {}) {
  const result = await researchMarket(schedule, log);
  const videos = pickCandidates(result.ds.filter((b) => !usedIds.has(b.id) && !usedIds.has(b.link)), schedule);
  const b = schedule.chon
    ? videos.find((x) => x.id === schedule.chon || x.link === schedule.chon) || result.ds.find((x) => x.id === schedule.chon || x.link === schedule.chon)
    : videos[0];
  if (!b) {
    throw new Error('AI trình duyệt chưa trả về link video tham khảo cụ thể để tự động dựng — hãy lập báo cáo rồi bấm "Tạo video từ báo cáo"');
  }
  const painPoint = extractSection(result.baoCao.chu, /khách hàng than gì/i).slice(0, 480);
  const angle = extractSection(result.baoCao.chu, /gợi ý dựng video/i).slice(0, 1500);
  log(`Chọn: ${b.tieuDe.slice(0, 80)}`);
  return {
    bai: b,
    thamSo: {
      url: b.link,
      nen: b.nen === 'tiktok' || b.nen === 'douyin' ? 'tiktok' : 'khac',
      cheDo: schedule.cheDo || 'tu-dong',
      kieu: schedule.kieu || 'noi-dau',
      ai: !!schedule.ai,
      nganh: schedule.nganh || schedule.tuKhoa,
      noiDau: painPoint || undefined,
      gocNoiDung: [angle, `Video mẫu: ${b.tieuDe}`].filter(Boolean).join('\n').slice(0, 1900),
      giong: schedule.giong,
      xungHo: schedule.xungHo,
      vanPhong: schedule.vanPhong,
      thuMuc: schedule.thuMuc,
    },
  };
}
