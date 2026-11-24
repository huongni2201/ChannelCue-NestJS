// Nghiên cứu tự động cho lịch của cầu nối: chạy được khi trình duyệt đã tắt.
// Tìm video TikTok theo từ khoá (top hoặc trend), đọc bình luận, AI rút nỗi đau → tham số cho make-video.mjs.
import { api } from './http.mjs';
const API = 'https://revidapi.com';
const DAY_MS = 8.64e7;

// 19/11/2026: không dùng fetch — Node tự ngắt sau 300 giây chờ header, báo cáo AI dài bị cắt.
interface ApiResponse {
  error?: { message?: string };
  // Search and comment payloads have provider-specific shapes.
  data?: any;
  choices?: { message?: { content?: string } }[];
}

type Log = (message: string) => void;

export const usesDirectResearch = () => !!(process.env.TIKHUB_API_KEY?.trim() && process.env.GEMINI_API_KEY?.trim());

async function callApi(apiKey: string, path: string, body: object): Promise<ApiResponse> {
  if (path === '/v1/chat/completions' && usesDirectResearch()) {
    const { status, data } = await api.post<ApiResponse>('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', body, {
      headers: { Authorization: `Bearer ${process.env.GEMINI_API_KEY.trim()}` }, timeout: 180_000,
    });
    if (status >= 300) throw new Error(`Gemini API lỗi HTTP ${status}`);
    return data;
  }
  const timeoutMs = path === '/v1/chat/completions' ? 1200000 : 120000;
  const { status, data: text } = await api.post<string>(API + path, body, { headers: { 'x-api-key': apiKey }, timeout: timeoutMs, responseType: 'text' })
    .catch((e) => { throw e.code === 'ECONNABORTED' ? new Error(`${path} quá ${timeoutMs / 60000} phút`) : e; });
  let j: ApiResponse = {}; try { j = JSON.parse(text); } catch {}
  if (status < 200 || status >= 300) throw new Error(j?.error?.message || `${path} lỗi ${status}`);
  return j;
}

async function tikHub(path: string, params: object, method = 'GET') {
  const key = process.env.TIKHUB_API_KEY?.trim();
  if (!key) throw new Error('Thiếu TIKHUB_API_KEY');
  const { status, data } = await api.request({
    method, url: `https://api.tikhub.io/api/v1/${path}`,
    headers: { Authorization: `Bearer ${key}` },
    ...(method === 'GET' ? { params } : { data: params }), timeout: 60_000,
  });
  if (status >= 300 || data?.code !== 200 || data.data == null) throw new Error(`TikHub ${path}: lỗi ${status >= 300 ? status : data?.code || status}`);
  return data.data;
}

export function isXiaohongshuLink(link: string) {
  if (!URL.canParse(link)) return false;
  const url = new URL(link);
  return /^https?:$/.test(url.protocol) && /(^|\.)(xiaohongshu\.com|xhslink\.(com|cn))$/.test(url.hostname);
}

export async function xiaohongshuVideoUrl(link: string) {
  const noteId = /\/(?:explore|discovery\/item)\/([a-f\d]{24})(?:\/|$)/i.exec(new URL(link).pathname)?.[1];
  const response = await tikHub('xiaohongshu/app_v2/get_video_note_detail', noteId ? { note_id: noteId } : { share_text: link });
  const detail = response.data ?? response;
  const notes = Array.isArray(detail) ? detail : detail.note_list ?? detail.notes ?? detail.items ?? [detail];
  const candidates = notes.flatMap((entry) => entry.note_list ?? [entry.note ?? entry]);
  const note = noteId ? candidates.find((item) => (item.note_id ?? item.id) === noteId) : candidates.length === 1 ? candidates[0] : undefined;
  const streams = note?.video_info_v2?.media?.stream?.h264 ?? note?.video?.media?.stream?.h264 ?? [];
  const urls = streams.flatMap((stream) => [stream.master_url, ...(stream.backup_urls ?? [])]);
  for (const value of urls) {
    if (typeof value !== 'string' || !URL.canParse(value)) continue;
    const url = new URL(value);
    if (!/^https?:$/.test(url.protocol) || url.port || url.username || url.password || !/(^|\.)xhscdn\.com$/.test(url.hostname)) continue;
    url.protocol = 'https:';
    return url.href;
  }
  throw new Error('TikHub không trả được link phát cho video Xiaohongshu này');
}

const toNumber = (x) => Number(x) || 0;
function withViewsPerHour(b) {
  const hoursSince = b.ngay ? Math.max(1, (Date.now() - b.ngay) / 3.6e6) : 0;
  return { anh: '', ...b, xemGio: b.xem == null ? null : hoursSince && b.xem ? Math.round(b.xem / hoursSince) : 0 };
}
/** "4 weeks ago", "3 giờ trước" → mốc ms (ước). */
function parseAge(s) {
  const m = /(\d+)\s*(second|minute|hour|day|week|month|year|giây|phút|giờ|ngày|tuần|tháng|năm)/i.exec(s || '');
  if (!m) return null;
  const UNIT_MS = { second: 1e3, giây: 1e3, minute: 6e4, phút: 6e4, hour: 3.6e6, giờ: 3.6e6, day: 8.64e7, ngày: 8.64e7, week: 6.048e8, tuần: 6.048e8, month: 2.592e9, tháng: 2.592e9, year: 3.1536e10, năm: 3.1536e10 };
  return Date.now() - Number(m[1]) * UNIT_MS[m[2].toLowerCase()];
}
function parseLength(x) {
  if (typeof x === 'number') return x || null;
  const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(String(x || '').trim());
  return m ? (m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2]) : null;
}
function toVideo(a, platform) {
  const ms = toNumber(a.video?.duration) || toNumber(a.duration);
  return withViewsPerHour({
    id: String(a.aweme_id), nen: platform, tieuDe: String(a.desc || '').slice(0, 200), kenh: String(a.author?.nickname || a.author?.unique_id || ''),
    link: platform === 'douyin' ? `https://www.douyin.com/video/${a.aweme_id}` : a.share_url?.split('?')[0] || `https://www.tiktok.com/@${a.author?.unique_id}/video/${a.aweme_id}`,
    ngay: a.create_time ? a.create_time * 1000 : null, xem: toNumber(a.statistics?.play_count), thich: toNumber(a.statistics?.digg_count),
    binhLuan: toNumber(a.statistics?.comment_count), giay: ms ? Math.round(ms > 1000 ? ms / 1000 : ms) : null, anh: a.video?.cover?.url_list?.[0] || '',
  });
}
/** Cùng bộ nền tảng video với trang Nghiên cứu; đều là nguồn dựng được (tải video về máy). */
export const PLATFORMS = { tiktok: 'TikTok', youtube: 'YouTube', instagram: 'Instagram Reels', douyin: 'Douyin (Trung Quốc)', kuaishou: 'Kuaishou (Trung Quốc)', xiaohongshu: 'Xiaohongshu' };
const FETCHERS = {
  tiktok: async (k, keyword) => ((await callApi(k, '/v1/tiktok/search', { keyword: keyword }))?.data?.search_item_list || []).map((x) => x.aweme_info).filter(Boolean).map((a) => toVideo(a, 'tiktok')),
  douyin: async (k, keyword) => (((d) => d?.data || d?.aweme_list?.map((a) => ({ aweme_info: a })) || [])((await callApi(k, '/v1/douyin/search', { keyword: keyword }))?.data)).map((x) => x.aweme_info).filter(Boolean).map((a) => toVideo(a, 'douyin')),
  youtube: async (k, keyword) => ((await callApi(k, '/v1/youtube/search', { keyword: keyword }))?.data?.videos || []).map((v) => withViewsPerHour({
    id: 'yt-' + v.video_id, nen: 'youtube', tieuDe: v.title || '', kenh: v.author || '', link: `https://www.youtube.com/watch?v=${v.video_id}`,
    ngay: parseAge(v.published_time), xem: toNumber(v.number_of_views), thich: 0, binhLuan: 0,
    giay: toNumber(v.length_seconds) || parseLength(v.length_text || v.video_length || v.duration) || null, anh: `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`,
  })),
  instagram: async (k, keyword) => ((await callApi(k, '/v1/instagram/search', { keyword: keyword }))?.data?.data?.items || []).filter((m) => m.code).map((m) => withViewsPerHour({
    id: 'ig-' + m.code, nen: 'instagram', tieuDe: String(m.caption?.text || '').slice(0, 200), kenh: m.user?.username || '',
    link: `https://www.instagram.com/reel/${m.code}/`, ngay: m.taken_at ? m.taken_at * 1000 : null,
    xem: toNumber(m.play_count), thich: toNumber(m.like_count), binhLuan: toNumber(m.comment_count), giay: toNumber(m.video_duration) || null,
  })),
  kuaishou: async (k, keyword) => ((await callApi(k, '/v1/kuaishou/search', { keyword: keyword }))?.data?.mixFeeds || []).map((x) => x.feed).filter((f) => f?.photo_id).map((f) => {
    const photoId = /photoId=([^&]+)/.exec(f.share_info || '')?.[1];
    return withViewsPerHour({
      id: 'ks-' + f.photo_id, nen: 'kuaishou', tieuDe: String(f.caption || '').slice(0, 200), kenh: f.user_name || '',
      link: photoId ? `https://www.kuaishou.com/short-video/${photoId}` : 'https://www.kuaishou.com', ngay: toNumber(f.timestamp) || null,
      xem: toNumber(f.view_count), thich: toNumber(f.like_count), binhLuan: toNumber(f.comment_count), giay: null,
    });
  }),
};

const directSearch = {
  xiaohongshu: async (keyword: string, huong: string) => {
    const d = await tikHub('xiaohongshu/app_v2/search_notes', {
      keyword, page: 1, note_type: '视频笔记',
      sort_type: huong === 'trend' ? 'time_descending' : 'popularity_descending',
    });
    const items = d.data?.items ?? d.items;
    if (!Array.isArray(items)) throw new Error('TikHub không trả danh sách video Xiaohongshu');
    return items.filter((entry) => entry.model_type === 'note' && entry.note?.type === 'video' && /^[a-f\d]{24}$/i.test(entry.note.id)).map(({ note }) => {
      const url = new URL(`https://www.xiaohongshu.com/explore/${note.id}`);
      if (note.xsec_token) {
        url.searchParams.set('xsec_token', note.xsec_token);
        url.searchParams.set('xsec_source', 'pc_search');
      }
      const views = note.view_count ?? note.play_count;
      return withViewsPerHour({
        id: 'xhs-' + note.id, nen: 'xiaohongshu', tieuDe: String(note.title || note.desc || '').slice(0, 200),
        kenh: note.user?.nickname || '', link: url.href, ngay: toNumber(note.timestamp) * 1000 || null,
        xem: views == null ? null : parseViewCount(views), thich: parseViewCount(note.liked_count ?? note.likes ?? note.like_count),
        giay: toNumber(note.video_info_v2?.media?.video?.duration ?? note.video_duration) || null,
        anh: note.cover?.url ?? note.images_list?.[0]?.url ?? '',
      });
    });
  },
  tiktok: async (keyword: string) => {
    const d = await tikHub('tiktok/web/fetch_search_video', { keyword, count: 20, offset: 0 });
    return (d.data ?? d.item_list ?? d.itemList ?? d.search_item_list).map((entry) => {
      const a = entry.aweme_info ?? entry.item ?? entry;
      if (a.aweme_id) return toVideo(a, 'tiktok');
      if (!a.id || !a.author?.uniqueId) return null;
      return withViewsPerHour({
        id: String(a.id), nen: 'tiktok', tieuDe: a.desc || '', kenh: a.author.nickname || a.author.uniqueId,
        link: `https://www.tiktok.com/@${a.author.uniqueId}/video/${a.id}`, ngay: a.createTime ? Number(a.createTime) * 1000 : null,
        xem: toNumber(a.stats?.playCount), thich: toNumber(a.stats?.diggCount), giay: toNumber(a.video?.duration) || null, anh: a.video?.cover || '',
      });
    }).filter(Boolean);
  },
  douyin: async (keyword: string) => {
    const d = await tikHub('douyin/search/fetch_video_search_v1', { keyword, cursor: 0, content_type: '1' }, 'POST');
    return d.data.map((entry) => entry.aweme_info).filter((a) => a?.aweme_id).map((a) => toVideo(a, 'douyin'));
  },
  youtube: async (keyword: string) => {
    const d = await tikHub('youtube/web_v2/get_general_search_v2', { keyword, type: 'video', sort_by: 'relevance' });
    return [...(d.videos ?? []), ...(d.shorts ?? [])].filter((v) => v.video_id).map((v) => withViewsPerHour({
      id: 'yt-' + v.video_id, nen: 'youtube', tieuDe: v.title || '', kenh: v.author?.name ?? v.channel?.name ?? (typeof v.author === 'string' ? v.author : ''),
      link: `https://www.youtube.com/watch?v=${v.video_id}`, ngay: Date.parse(v.publish_date) || parseAge(v.published_time ?? v.published_time_text),
      xem: parseViewCount(v.view_count ?? v.number_of_views ?? v.view_count_text), thich: 0,
      giay: toNumber(v.length_seconds) || parseLength(v.duration ?? v.length_text), anh: `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`,
    }));
  },
  instagram: async (keyword: string) => {
    const d = await tikHub('instagram/v2/search_reels', { keyword });
    return (d.items ?? d.data?.items).map((entry) => entry.media ?? entry).filter((m) => m.code).map((m) => withViewsPerHour({
      id: 'ig-' + m.code, nen: 'instagram', tieuDe: m.caption?.text || '', kenh: m.user?.username || '', link: `https://www.instagram.com/reel/${m.code}/`,
      ngay: m.taken_at ? Number(m.taken_at) * 1000 : null, xem: toNumber(m.play_count ?? m.view_count ?? m.video_view_count),
      thich: toNumber(m.like_count), giay: toNumber(m.video_duration) || null, anh: m.image_versions2?.candidates?.[0]?.url || '',
    }));
  },
  kuaishou: async (keyword: string) => {
    const d = await tikHub('kuaishou/app/search_video_v2', { keyword });
    return (d.mixFeeds ?? d.feeds ?? d.data?.mixFeeds ?? d.data?.feeds).map((entry) => entry.feed ?? entry.photo ?? entry).flatMap((f) => {
      const id = f.photo_id ?? f.photoId;
      const publicId = /photoId=([\w-]+)/.exec(f.share_info || '')?.[1] ?? f.eid ?? id;
      if (!id || !publicId) return [];
      const timestamp = toNumber(f.timestamp);
      return [withViewsPerHour({
        id: 'ks-' + id, nen: 'kuaishou', tieuDe: f.caption || '', kenh: f.user_name ?? f.userName ?? '',
        link: `https://www.kuaishou.com/short-video/${publicId}`, ngay: timestamp ? (timestamp < 1e11 ? timestamp * 1000 : timestamp) : null,
        xem: toNumber(f.view_count ?? f.viewCount), thich: toNumber(f.like_count ?? f.likeCount), giay: null,
      })];
    });
  },
};

function parseViewCount(value: unknown) {
  if (typeof value === 'number') return value;
  const text = String(value ?? '').trim();
  const compact = /^([\d]+(?:[.,]\d+)?)\s*([kmb]\b|万|亿)/i.exec(text);
  if (compact) return Math.round(Number(compact[1].replace(',', '.')) * ({ k: 1e3, m: 1e6, b: 1e9, 万: 1e4, 亿: 1e8 }[compact[2].toLowerCase()]));
  return toNumber(/^[\d,.\s]+/.exec(text)?.[0].replace(/\D/g, ''));
}

const stripDiacritics = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
const STOPWORDS = new Set(['va', 'cho', 'cua', 'la', 'cac', 'nhung', 'voi', 'the', 'and', 'for', 'of', 'to', 'in', 'a', 'an', 'nao', 'gi', 'co', 'khong', 'nen']);
/** Cùng luật với trang Nghiên cứu: nguồn hay trả bài hot không dính từ khoá, giữ bài có ≥ một nửa số từ. */
/** Số từ khoá có trong tiêu đề/kênh; -1 khi không đo được (từ khoá chữ Hán hoặc toàn từ rỗng). */
function keywordScore(b, keyword) {
  if (/[\u3400-\u9fff]/.test(keyword)) return -1;
  const words = stripDiacritics(keyword).split(/[^a-z0-9]+/).filter((t) => t && !STOPWORDS.has(t));
  if (!words.length) return -1;
  const chu = ' ' + stripDiacritics(b.tieuDe + ' ' + b.kenh).replace(/[^a-z0-9]+/g, ' ') + ' ';
  return words.filter((t) => chu.includes(' ' + t + ' ') || (t.length >= 4 && chu.includes(t))).length;
}
export function matchesKeyword(b, keyword) {
  const d = keywordScore(b, keyword);
  return d < 0 || d >= Math.ceil(stripDiacritics(keyword).split(/[^a-z0-9]+/).filter((t) => t && !STOPWORDS.has(t)).length / 2);
}
/** Giữ video khớp chủ đề và bảo toàn thứ tự xếp hạng theo lượt xem. */
const CHINESE_PLATFORMS = new Set(['douyin', 'kuaishou', 'xiaohongshu']);
// Tiêu đề tiếng Trung dựa vào truy vấn đã dịch.
const filterByKeyword = (videos, keyword) => videos.filter((b) => CHINESE_PLATFORMS.has(b.nen) || keywordScore(b, keyword) !== 0);
/** ngan < 60s, vua 60–180s, dai > 180s; bài không rõ độ dài vẫn giữ. */
export const filterByLength = (videos, d) => (!d || d === 'all' ? videos : videos.filter((b) => b.giay == null || (d === 'ngan' ? b.giay < 60 : d === 'vua' ? b.giay >= 60 && b.giay <= 180 : b.giay > 180)));

/** Cùng luật với trang Nghiên cứu: top = nhiều xem nhất trong khung (mặc định 90 ngày), trend = 7 ngày, xếp theo xem/giờ. */
export function rank(videos, huong, khung) {
  const age = (b) => (b.ngay ? Date.now() - b.ngay : Infinity);
  const days = huong === 'trend' ? Math.min(7, khung || 7) : khung || 90;
  return sortByViews(videos.filter((b) => age(b) <= days * DAY_MS), huong);
}

const sortByViews = (videos, huong) => videos.sort((a, b) => {
  if (a.xem == null && b.xem == null) return b.thich - a.thich;
  if (a.xem == null || b.xem == null) return a.xem == null ? 1 : -1;
  return huong === 'trend' ? b.xemGio - a.xemGio || b.xem - a.xem : b.xem - a.xem;
});

const PLAN_PROMPT = 'Bạn lập kế hoạch nghiên cứu thị trường Việt Nam. Trả về DUY NHẤT JSON dạng '
  + '{"truyVan":[{"tu":"từ khoá","nen":["tiktok","youtube"]}]}. nen chỉ lấy trong danh sách nền tảng được dùng. '
  + 'Từ khoá tiếng Việt, RIÊNG douyin, kuaishou và xiaohongshu dùng truy vấn tiếng Trung giản thể (vd máy lọc nước → 净水器), instagram nên dùng từ tiếng Anh. '
  + 'Mỗi nền tảng được dùng phải có ít nhất 1 truy vấn. Tối đa 6 truy vấn: 1-2 về thị trường/đối thủ, còn lại tìm NỖI ĐAU khách theo nhiều cách khác nhau (review, phàn nàn, có nên mua, so sánh, lỗi hay gặp, giá). '
  + 'Từ khoá ngắn 2-5 chữ đúng như khách hàng tự gõ.';
async function translateToChinese(schedule, apiKey) {
  const d = await callApi(apiKey, '/v1/chat/completions', { model: schedule.model || 'gemini-3.8-flash', messages: [{ role: 'user', content: `Dịch sang từ khoá tìm kiếm tiếng Trung giản thể, 2-6 chữ, chỉ trả từ khoá: ${schedule.tuKhoa}` }] });
  return String(d?.choices?.[0]?.message?.content || '').trim().split('\n')[0].slice(0, 40) || schedule.tuKhoa;
}
const platformsOf = (schedule) => { const n = (Array.isArray(schedule.nen) ? schedule.nen : []).filter((x) => Object.hasOwn(PLATFORMS, x)); return n.length ? n : ['tiktok']; };

/** Cùng cách trang Nghiên cứu: AI đọc ngành/khu vực/đối thủ/tài liệu rồi đặt truy vấn cho từng nền tảng. */
async function plan(schedule, apiKey, log) {
  const platforms = platformsOf(schedule);
  const nonChinese = platforms.filter((n) => !CHINESE_PLATFORMS.has(n));
  const defaultQuery = [{ tu: schedule.tuKhoa, nen: platforms }];
  try {
    const d = await callApi(apiKey, '/v1/chat/completions', {
      model: schedule.model || 'gemini-3.8-flash', response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: PLAN_PROMPT },
        { role: 'user', content: `Nền tảng được dùng: ${platforms.join(', ')}\nHướng: ${schedule.huong === 'trend' ? 'video mới 7 ngày đang lên' : 'video nhiều xem nhất'}\n${schedule.taiLieu ? `Tài liệu doanh nghiệp (trích):\n${schedule.taiLieu.slice(0, 6000)}\n` : ''}Kinh doanh: ${schedule.tuKhoa}\nKhu vực: ${schedule.khuVuc || 'Việt Nam'}\nĐối thủ: ${schedule.doiThu || 'chưa rõ'}\nThương hiệu của mình: ${schedule.thuongHieu || 'chưa rõ'}` },
      ],
    });
    const parsed = JSON.parse(/\{[\s\S]*\}/.exec(d?.choices?.[0]?.message?.content || '')?.[0] || '{}');
    const queries = (Array.isArray(parsed.truyVan) ? parsed.truyVan : []).map((t) => ({ tu: String(t?.tu || '').trim().slice(0, 80), nen: (Array.isArray(t?.nen) ? t.nen : []).filter((n) => platforms.includes(n)) }))
      .filter((t) => t.tu && t.nen.length).slice(0, 6);
    // Nền Trung Quốc AI quên đặt truy vấn: dịch từ khoá gốc sang tiếng Trung.
    for (const n of platforms.filter((x) => CHINESE_PLATFORMS.has(x) && !queries.some((t) => t.nen.includes(x)))) {
      const chineseQuery = queries.find((t) => /[\u4e00-\u9fff]/.test(t.tu));
      if (chineseQuery) chineseQuery.nen.push(n); else queries.push({ tu: await translateToChinese(schedule, apiKey), nen: [n] });
    }
    if (queries.length) {
      // Từ khoá gốc của khách luôn được tìm trên các nền tiếng Việt.
      if (nonChinese.length) {
        const original = queries.find((t) => t.tu.toLowerCase() === schedule.tuKhoa.toLowerCase());
        if (original) original.nen = [...new Set([...original.nen, ...nonChinese])];
        else queries.unshift({ tu: schedule.tuKhoa, nen: nonChinese });
      }
      return queries.slice(0, 8);
    }
  } catch { /* AI lỗi: dùng kế hoạch mặc định */ }
  log('AI không lập được kế hoạch, tìm theo từ khoá gốc');
  return defaultQuery;
}

/** Tìm theo kế hoạch AI trên các nền đã chọn; mỗi kết quả phải khớp từ khoá của chính lượt tìm, rồi xếp theo độ khớp với ngành. */
export async function findVideos(schedule, apiKey, log: Log = () => {}) {
  const queryPlan = await plan(schedule, apiKey, log);
  const query = queryPlan.map((t) => `${t.tu} (${t.nen.map((n) => PLATFORMS[n].split(' ')[0]).join(', ')})`);
  log(`Kế hoạch tìm: ${query.join('; ')}`);
  const seen = new Map(), matched = new Set(), error = [];
  // Khoá chỉ cho vài lệnh chạy cùng lúc: tìm theo hàng 3 luồng, không bắn hết một lượt.
  const job = queryPlan.flatMap((t) => t.nen.map((n) => [t.tu, n]));
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let v; (v = job.shift());) {
      const [keyword, n] = v;
      try {
        if (n === 'xiaohongshu' && !usesDirectResearch()) throw new Error('Cần TIKHUB_API_KEY và GEMINI_API_KEY');
        const found = usesDirectResearch() ? await directSearch[n](keyword, schedule.huong) : await FETCHERS[n](apiKey, keyword);
        for (const b of found) { seen.set(b.id, b); if (matchesKeyword(b, keyword)) matched.add(b.id); }
      } catch (e) { error.push(`${PLATFORMS[n]} “${keyword}”: ${e.message}`); }
    }
  }));
  for (const l of error) log(l);
  const results = [...seen.values()], khung = Number(schedule.khung) || 0;
  // Đúng từ của lượt tìm + dính chủ đề chính; không có thì nới dần.
  const relaxations = [
    () => filterByKeyword(filterByLength(rank(results.filter((b) => matched.has(b.id)), schedule.huong, khung), schedule.doDai), schedule.tuKhoa),
    () => filterByKeyword(filterByLength(rank(results, schedule.huong, khung), schedule.doDai), schedule.tuKhoa),
    () => filterByKeyword(sortByViews(results, schedule.huong), schedule.tuKhoa),
  ];
  for (let i = 0; i < relaxations.length; i++) { const videos = relaxations[i](); if (videos.length || i === relaxations.length - 1) return { tong: seen.size, ds: splitEvenly(videos, 30), noi: i, truyVan: query, loi: error }; }
}

/** n chỗ đầu chia đều theo nền tảng (giữ thứ hạng trong từng nền), để TikTok/YouTube không chiếm hết chỗ của nền khác. */
function splitEvenly(videos, n) {
  const byPlatform = new Map(); for (const b of videos) (byPlatform.get(b.nen) || byPlatform.set(b.nen, []).get(b.nen)).push(b);
  const perPlatform = Math.ceil(n / Math.max(1, byPlatform.size)), headItems = [];
  for (const l of byPlatform.values()) headItems.push(...l.slice(0, perPlatform));
  const picked = new Set(videos.filter((b) => headItems.includes(b)).slice(0, n));
  for (const b of videos) { if (picked.size >= n) break; picked.add(b); }
  return [...videos.filter((b) => picked.has(b)), ...videos.filter((b) => !picked.has(b))];
}

/** Trả { bai, thamSo } cho một video, hoặc ném lỗi có câu dễ hiểu. */
export async function research(schedule, apiKey, usedIds, log) {
  const { tong, ds: hop } = await findVideos(schedule, apiKey, log);
  const videos = hop.filter((b) => !usedIds.has(b.id));
  log(`${tong} video, ${videos.length} đúng từ khoá, hợp khung ngày/độ dài và chưa dựng`);
  const b = schedule.chon ? videos.find((x) => x.id === schedule.chon) || hop.find((x) => x.id === schedule.chon) : videos[0];
  if (!b) throw new Error(schedule.huong === 'trend' ? 'Không có video mới trong 7 ngày cho từ khoá này' : 'Không còn video top chưa dựng');
  log(`Chọn: ${b.tieuDe.slice(0, 80)} · ${b.xem == null ? `${b.thich} thích, thiếu lượt xem` : `${b.xem} xem · ${b.xemGio} xem/giờ`}`);

  let comments = [];
  try {
    comments = (await fetchComments(apiKey, b)).map((c) => c.chu.slice(0, 200));
  } catch { /* video tắt bình luận: vẫn dựng theo tiêu đề */ }
  log(`${comments.length} bình luận`);

  const d = await callApi(apiKey, '/v1/chat/completions', {
    model: schedule.model || 'gemini-3.8-flash', response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: 'Bạn là người làm nội dung bán hàng Việt Nam. Từ video mẫu và bình luận thật, rút ra nỗi đau khách đang than và góc nội dung cho video mới của doanh nghiệp. Chỉ dùng điều có trong dữ liệu, không bịa số liệu. Trả JSON {"noiDau":"1-3 nỗi đau, mỗi ý một dòng","goc":"2-3 câu góc nội dung: mở bằng nỗi đau, giải pháp là sản phẩm"}.' },
      { role: 'user', content: `Doanh nghiệp/ngành: ${schedule.nganh || schedule.tuKhoa}\n${schedule.moTa ? `Sản phẩm: ${schedule.moTa.slice(0, 1500)}\n` : ''}Video mẫu (${b.xem == null ? `${b.thich} thích, thiếu lượt xem` : `${b.xem} xem`}): ${b.tieuDe}\nBình luận:\n${comments.slice(0, 40).join('\n') || '(không có)'}` },
    ],
  });
  let parsedPain: { noiDau?: string; goc?: string } = {};
  try { parsedPain = JSON.parse(/\{[\s\S]*\}/.exec(d?.choices?.[0]?.message?.content || '')?.[0] || '{}'); } catch { /* dùng mặc định bên dưới */ }
  const painPoint = String(parsedPain.noiDau || '').slice(0, 480);
  log(`Nỗi đau: ${painPoint.replace(/\n/g, ' · ') || '(AI không rút được, dựng theo video mẫu)'}`);
  return {
    bai: b,
    thamSo: {
      url: b.link, nen: b.nen === 'tiktok' || b.nen === 'douyin' ? 'tiktok' : 'khac', cheDo: schedule.cheDo || 'tu-dong', kieu: schedule.kieu || 'noi-dau', ai: !!schedule.ai,
      nganh: schedule.nganh || schedule.tuKhoa, noiDau: painPoint || undefined,
      gocNoiDung: [parsedPain.goc, `Video mẫu: ${b.tieuDe}`].filter(Boolean).join('\n').slice(0, 1900),
      giong: schedule.giong, xungHo: schedule.xungHo, vanPhong: schedule.vanPhong, thuMuc: schedule.thuMuc,
    },
  };
}

async function fetchComments(apiKey, b) {
  if (usesDirectResearch()) {
    const { id, link, nen } = b;
    const requests = {
      tiktok: ['tiktok/web/fetch_post_comment', { aweme_id: id, cursor: 0, count: 20 }],
      youtube: ['youtube/web_v2/get_video_comments', { video_id: id.slice(3), sort_by: 'top', need_format: true }],
      instagram: ['instagram/v2/fetch_post_comments', { code_or_url: link, sort_by: 'popular' }],
      douyin: ['douyin/web/fetch_video_comments', { aweme_id: id, cursor: 0, count: 20 }],
      kuaishou: ['kuaishou/app/fetch_video_comment', { photo_id: id.slice(3) }],
      xiaohongshu: ['xiaohongshu/app_v2/get_note_comments', { note_id: id.slice(4), index: 0, sort_strategy: 'like_count' }],
    } as const;
    const [path, params] = requests[nen];
    const d = await tikHub(path, params);
    return (d.comments ?? d.items ?? d.commentList ?? d.data?.comments ?? []).map((c) => ({
      chu: String(c.text ?? c.content ?? c.comment ?? '').replace(/\s+/g, ' ').slice(0, 300),
      thich: parseViewCount(c.digg_count ?? c.like_count ?? c.comment_like_count ?? c.likeCount),
    })).filter((c) => c.chu);
  }
  if (b.nen !== 'tiktok' && b.nen !== 'youtube') return [];
  const j = b.nen === 'tiktok' ? await callApi(apiKey, '/v1/tiktok/comments', { aweme_id: b.id, count: 50 }) : await callApi(apiKey, '/v1/youtube/comments', { video_id: b.id.slice(3) });
  return (j?.data?.comments || j?.data?.data?.comments || []).map((c) => ({ chu: String(c.text || c.content || c.comment || '').replace(/\s+/g, ' ').slice(0, 300), thich: toNumber(c.digg_count ?? c.like_count ?? c.likes), bai: b.tieuDe.slice(0, 60) })).filter((c) => c.chu);
}

const EXTRACT_RULES = ' Mọi nhận định về thị trường phải trích số nguồn dạng [n] (nhiều nguồn viết [1][4]) lấy từ danh sách NGUỒN; không có nguồn thì không viết. Không bịa số liệu.';
const REPORT_PROMPT = 'Bạn là trưởng phòng nghiên cứu thị trường, viết báo cáo cho chủ doanh nghiệp. Dùng đúng các mục markdown sau: '
  + '## Tóm tắt (3-5 ý quan trọng nhất), ## Xu hướng đang lên, ## Đối thủ & thương hiệu, ## Khách hàng than gì, '
  + '## Video top đúng ngách (bảng 5-10 dòng, xếp theo lượt xem giảm dần: Video [n] | Nền tảng | Lượt xem | Đánh vào nỗi đau nào (lấy từ mục Khách hàng than gì) | Vì sao chạy: câu mở/góc nội dung; ghi “chưa có dữ liệu” khi nguồn thiếu lượt xem, không lấy lượt thích thay thế; CHỈ lấy video thật sự cùng ngách, bỏ video lạc đề dù nhiều view; ghi rõ nếu không đủ video đúng ngách), '
  + '## Chân dung khách hàng (ai, tuổi/nghề nếu thấy, nhu cầu, rào cản mua), ## Tệp khách hàng nên nhắm (2-4 tệp, mỗi tệp một dòng), '
  + '## Hướng tiếp cận & từ khoá (mỗi tệp: kênh, góc nội dung, 3-5 từ khoá/hashtag), '
  + '## Đề xuất hành động (đánh số theo ưu tiên, mỗi đề xuất ghi việc cụ thể làm trong 7 ngày), ## Rủi ro cần theo dõi, '
  + '## Gợi ý dựng video (tối đa 4 dòng: câu mở mới, các cảnh nên quay bằng tư liệu của doanh nghiệp, lời kêu gọi hành động và nguồn tham khảo). '
  + 'Dùng tiêu đề và bình luận để gợi ý, chỉ diễn giải điều có bằng chứng. Mô tả góc dựng như đề xuất cho video mới.' + EXTRACT_RULES;

/** Báo cáo từ video đã lọc và bình luận của các video top. Số [n] trùng thứ tự danh sách kết quả. */
export async function report(schedule, apiKey, videos, log: Log = () => {}) {
  const direct = usesDirectResearch();
  const eligible = direct ? videos : videos.filter((b) => b.nen === 'tiktok' || b.nen === 'youtube');
  const platforms = [...new Set(eligible.map((b) => b.nen))];
  const firstPerPlatform = platforms.map((platform) => eligible.find((b) => b.nen === platform));
  const samples = [...new Set([...firstPerPlatform, ...eligible])].slice(0, direct ? Object.keys(PLATFORMS).length : 4);
  const comments = [];
  for (const b of samples) {
    const entries = await fetchComments(apiKey, b).catch(() => []);
    const source = videos.indexOf(b) + 1;
    comments.push(...entries.sort((a, c) => c.thich - a.thich).slice(0, 10).map((entry) => ({ ...entry, source })));
  }
  log(`${comments.length} bình luận`);
  const sources = videos.slice(0, 60).map((b, i) => [`[${i + 1}] ${PLATFORMS[b.nen]}`, b.kenh, b.tieuDe.replace(/\s+/g, ' '),
    b.ngay ? `đăng ${new Date(b.ngay).toLocaleDateString('vi-VN')}` : 'không rõ ngày', b.xem ? `xem ${b.xem}` : '', b.xemGio ? `${b.xemGio} xem/giờ` : '', b.thich ? `thích ${b.thich}` : ''].filter(Boolean).join(' | ')).join('\n');
  const commentLines = comments.map((c) => `- [${c.source}] "${c.chu}" (${c.thich} thích)`).join('\n');
  const d = await callApi(apiKey, '/v1/chat/completions', {
    model: schedule.model || 'gemini-3.8-flash',
    messages: [
      { role: 'system', content: REPORT_PROMPT },
      { role: 'user', content: `Doanh nghiệp: ${schedule.tuKhoa}${schedule.thuongHieu ? ` · Thương hiệu của chính người đọc: ${schedule.thuongHieu} (KHÔNG xếp vào đối thủ; nếu nguồn nhắc tới thì ghi là "bạn")` : ''} · Khu vực: ${schedule.khuVuc || 'Việt Nam'} · Đối thủ đã biết: ${schedule.doiThu || 'chưa rõ'}\n`
        + `Hướng: ${schedule.huong === 'trend' ? 'đang lên 7 ngày' : 'top'}\n\nNGUỒN:\n${sources}`
        + (schedule.taiLieu ? `\n\nTÀI LIỆU CỦA CHÍNH DOANH NGHIỆP (chỉ dùng cho Đề xuất hành động và Hướng tiếp cận, ghi "(theo tài liệu của bạn)"):\n${schedule.taiLieu.slice(0, 6000)}` : '')
        + (commentLines ? `\n\nBÌNH LUẬN KHÁCH (trích từ video top, dẫn bằng số nguồn của video đó):\n${commentLines}` : '') },
    ],
  });
  return { chu: String(d?.choices?.[0]?.message?.content || '').trim(), binhLuan: comments.length };
}
