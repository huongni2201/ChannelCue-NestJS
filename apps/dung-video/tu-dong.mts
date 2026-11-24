// Nghiên cứu tự động cho lịch của cầu nối: chạy được khi trình duyệt đã tắt.
// Tìm video TikTok theo từ khoá (top hoặc trend), đọc bình luận, AI rút nỗi đau → tham số cho dung.mjs.
import https from 'node:https';
const API = 'https://revidapi.com';
const NGAY = 8.64e7;

// 19/11/2026: không dùng fetch — Node tự ngắt sau 300 giây chờ header, báo cáo AI dài bị cắt.
interface ApiResponse {
  error?: { message?: string };
  // Search and comment payloads have provider-specific shapes.
  data?: any;
  choices?: { message?: { content?: string } }[];
}

type Log = (message: string) => void;

async function callApi(apiKey: string, path: string, body: object): Promise<ApiResponse> {
  const han = path === '/v1/chat/completions' ? 1200000 : 120000;
  const buf = Buffer.from(JSON.stringify(body));
  const { status, text } = await new Promise<{ status: number; text: string }>((ok, error) => {
    const ra = https.request(API + path, { method: 'POST', headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json', 'Content-Length': buf.length }, timeout: han }, (r) => {
      const a = []; r.on('data', (c) => a.push(c)); r.on('end', () => ok({ status: r.statusCode || 0, text: Buffer.concat(a).toString() })); r.on('error', error);
    });
    ra.on('timeout', () => ra.destroy(new Error(`${path} quá ${han / 60000} phút`)));
    ra.on('error', error); ra.end(buf);
  });
  let j: ApiResponse = {}; try { j = JSON.parse(text); } catch {}
  if (status < 200 || status >= 300) throw new Error(j?.error?.message || `${path} lỗi ${status}`);
  return j;
}

const so = (x) => Number(x) || 0;
function cham(b) {
  const gio = b.ngay ? Math.max(1, (Date.now() - b.ngay) / 3.6e6) : 0;
  return { anh: '', ...b, xemGio: gio && b.xem ? Math.round(b.xem / gio) : 0 };
}
/** "4 weeks ago", "3 giờ trước" → mốc ms (ước). */
function parseAge(s) {
  const m = /(\d+)\s*(second|minute|hour|day|week|month|year|giây|phút|giờ|ngày|tuần|tháng|năm)/i.exec(s || '');
  if (!m) return null;
  const don = { second: 1e3, giây: 1e3, minute: 6e4, phút: 6e4, hour: 3.6e6, giờ: 3.6e6, day: 8.64e7, ngày: 8.64e7, week: 6.048e8, tuần: 6.048e8, month: 2.592e9, tháng: 2.592e9, year: 3.1536e10, năm: 3.1536e10 };
  return Date.now() - Number(m[1]) * don[m[2].toLowerCase()];
}
function parseLength(x) {
  if (typeof x === 'number') return x || null;
  const m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(String(x || '').trim());
  return m ? (m[3] != null ? +m[1] * 3600 + +m[2] * 60 + +m[3] : +m[1] * 60 + +m[2]) : null;
}
function aweme(a, nen) {
  const ms = so(a.video?.duration) || so(a.duration);
  return cham({
    id: String(a.aweme_id), nen, tieuDe: String(a.desc || '').slice(0, 200), kenh: String(a.author?.nickname || a.author?.unique_id || ''),
    link: nen === 'douyin' ? `https://www.douyin.com/video/${a.aweme_id}` : a.share_url?.split('?')[0] || `https://www.tiktok.com/@${a.author?.unique_id}/video/${a.aweme_id}`,
    ngay: a.create_time ? a.create_time * 1000 : null, xem: so(a.statistics?.play_count), thich: so(a.statistics?.digg_count),
    binhLuan: so(a.statistics?.comment_count), giay: ms ? Math.round(ms > 1000 ? ms / 1000 : ms) : null, anh: a.video?.cover?.url_list?.[0] || '',
  });
}
/** Cùng bộ nền tảng video với trang Nghiên cứu; đều là nguồn dựng được (tải video về máy). */
export const PLATFORMS = { tiktok: 'TikTok', youtube: 'YouTube', instagram: 'Instagram Reels', douyin: 'Douyin (Trung Quốc)', kuaishou: 'Kuaishou (Trung Quốc)' };
const LAY = {
  tiktok: async (k, tu) => ((await callApi(k, '/v1/tiktok/search', { keyword: tu }))?.data?.search_item_list || []).map((x) => x.aweme_info).filter(Boolean).map((a) => aweme(a, 'tiktok')),
  douyin: async (k, tu) => (((d) => d?.data || d?.aweme_list?.map((a) => ({ aweme_info: a })) || [])((await callApi(k, '/v1/douyin/search', { keyword: tu }))?.data)).map((x) => x.aweme_info).filter(Boolean).map((a) => aweme(a, 'douyin')),
  youtube: async (k, tu) => ((await callApi(k, '/v1/youtube/search', { keyword: tu }))?.data?.videos || []).map((v) => cham({
    id: 'yt-' + v.video_id, nen: 'youtube', tieuDe: v.title || '', kenh: v.author || '', link: `https://www.youtube.com/watch?v=${v.video_id}`,
    ngay: parseAge(v.published_time), xem: so(v.number_of_views), thich: 0, binhLuan: 0,
    giay: so(v.length_seconds) || parseLength(v.length_text || v.video_length || v.duration) || null, anh: `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`,
  })),
  instagram: async (k, tu) => ((await callApi(k, '/v1/instagram/search', { keyword: tu }))?.data?.data?.items || []).filter((m) => m.code).map((m) => cham({
    id: 'ig-' + m.code, nen: 'instagram', tieuDe: String(m.caption?.text || '').slice(0, 200), kenh: m.user?.username || '',
    link: `https://www.instagram.com/reel/${m.code}/`, ngay: m.taken_at ? m.taken_at * 1000 : null,
    xem: so(m.play_count), thich: so(m.like_count), binhLuan: so(m.comment_count), giay: so(m.video_duration) || null,
  })),
  kuaishou: async (k, tu) => ((await callApi(k, '/v1/kuaishou/search', { keyword: tu }))?.data?.mixFeeds || []).map((x) => x.feed).filter((f) => f?.photo_id).map((f) => {
    const ma = /photoId=([^&]+)/.exec(f.share_info || '')?.[1];
    return cham({
      id: 'ks-' + f.photo_id, nen: 'kuaishou', tieuDe: String(f.caption || '').slice(0, 200), kenh: f.user_name || '',
      link: ma ? `https://www.kuaishou.com/short-video/${ma}` : 'https://www.kuaishou.com', ngay: so(f.timestamp) || null,
      xem: so(f.view_count), thich: so(f.like_count), binhLuan: so(f.comment_count), giay: null,
    });
  }),
};

const stripDiacritics = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
const STOPWORDS = new Set(['va', 'cho', 'cua', 'la', 'cac', 'nhung', 'voi', 'the', 'and', 'for', 'of', 'to', 'in', 'a', 'an', 'nao', 'gi', 'co', 'khong', 'nen']);
/** Cùng luật với trang Nghiên cứu: nguồn hay trả bài hot không dính từ khoá, giữ bài có ≥ một nửa số từ. */
/** Số từ khoá có trong tiêu đề/kênh; -1 khi không đo được (từ khoá chữ Hán hoặc toàn từ rỗng). */
function diemTu(b, tu) {
  if (/[\u3400-\u9fff]/.test(tu)) return -1;
  const ds = stripDiacritics(tu).split(/[^a-z0-9]+/).filter((t) => t && !STOPWORDS.has(t));
  if (!ds.length) return -1;
  const chu = ' ' + stripDiacritics(b.tieuDe + ' ' + b.kenh).replace(/[^a-z0-9]+/g, ' ') + ' ';
  return ds.filter((t) => chu.includes(' ' + t + ' ') || (t.length >= 4 && chu.includes(t))).length;
}
export function dungTuKhoa(b, tu) {
  const d = diemTu(b, tu);
  return d < 0 || d >= Math.ceil(stripDiacritics(tu).split(/[^a-z0-9]+/).filter((t) => t && !STOPWORDS.has(t)).length / 2);
}
/** Giữ video khớp ít nhất 1 từ, khớp nhiều từ đứng trước, cùng điểm thì nhiều xem trước. */
const TRUNG = new Set(['douyin', 'kuaishou']);
// Video Douyin/Kuaishou đã khớp truy vấn tiếng Trung lúc tìm; tiêu đề tiếng Trung không so được với từ khoá tiếng Việt.
const ganTu = (ds, tu) => ds.map((b) => [TRUNG.has(b.nen) ? 1 : diemTu(b, tu), b]).filter(([d]) => d !== 0).sort((x, y) => y[0] - x[0] || y[1].xem - x[1].xem).map(([, b]) => b);
/** ngan < 60s, vua 60–180s, dai > 180s; bài không rõ độ dài vẫn giữ. */
export const filterByLength = (ds, d) => (!d || d === 'all' ? ds : ds.filter((b) => b.giay == null || (d === 'ngan' ? b.giay < 60 : d === 'vua' ? b.giay >= 60 && b.giay <= 180 : b.giay > 180)));

/** Cùng luật với trang Nghiên cứu: top = nhiều xem nhất trong khung (mặc định 90 ngày), trend = 7 ngày, xếp theo xem/giờ. */
export function rank(ds, huong, khung) {
  const tuoi = (b) => (b.ngay ? Date.now() - b.ngay : Infinity);
  if (huong === 'trend') return ds.filter((b) => tuoi(b) <= Math.min(7, khung || 7) * NGAY).sort((a, b) => b.xemGio - a.xemGio);
  return ds.filter((b) => tuoi(b) <= (khung || 90) * NGAY).sort((a, b) => b.xem - a.xem);
}

const PLAN_PROMPT = 'Bạn lập kế hoạch nghiên cứu thị trường Việt Nam. Trả về DUY NHẤT JSON dạng '
  + '{"truyVan":[{"tu":"từ khoá","nen":["tiktok","youtube"]}]}. nen chỉ lấy trong danh sách nền tảng được dùng. '
  + 'Từ khoá tiếng Việt, RIÊNG douyin và kuaishou phải là một truy vấn riêng với từ khoá tiếng Trung giản thể (vd máy lọc nước → 净水器), instagram nên dùng từ tiếng Anh. '
  + 'Mỗi nền tảng được dùng phải có ít nhất 1 truy vấn. Tối đa 6 truy vấn: 1-2 về thị trường/đối thủ, còn lại tìm NỖI ĐAU khách theo nhiều cách khác nhau (review, phàn nàn, có nên mua, so sánh, lỗi hay gặp, giá). '
  + 'Từ khoá ngắn 2-5 chữ đúng như khách hàng tự gõ.';
async function dichTrung(schedule, apiKey) {
  const d = await callApi(apiKey, '/v1/chat/completions', { model: schedule.model || 'gemini-3.8-flash', messages: [{ role: 'user', content: `Dịch sang từ khoá tìm kiếm tiếng Trung giản thể, 2-6 chữ, chỉ trả từ khoá: ${schedule.tuKhoa}` }] });
  return String(d?.choices?.[0]?.message?.content || '').trim().split('\n')[0].slice(0, 40) || schedule.tuKhoa;
}
const nenCua = (schedule) => { const n = (Array.isArray(schedule.nen) ? schedule.nen : []).filter((x) => LAY[x]); return n.length ? n : ['tiktok']; };

/** Cùng cách trang Nghiên cứu: AI đọc ngành/khu vực/đối thủ/tài liệu rồi đặt truy vấn cho từng nền tảng. */
async function plan(schedule, apiKey, ghi) {
  const nen = nenCua(schedule);
  const viet = nen.filter((n) => n !== 'douyin' && n !== 'kuaishou');
  const mac = [{ tu: schedule.tuKhoa, nen: viet.length ? viet : nen }];
  try {
    const d = await callApi(apiKey, '/v1/chat/completions', {
      model: schedule.model || 'gemini-3.8-flash', response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: PLAN_PROMPT },
        { role: 'user', content: `Nền tảng được dùng: ${nen.join(', ')}\nHướng: ${schedule.huong === 'trend' ? 'video mới 7 ngày đang lên' : 'video nhiều xem nhất'}\n${schedule.taiLieu ? `Tài liệu doanh nghiệp (trích):\n${schedule.taiLieu.slice(0, 6000)}\n` : ''}Kinh doanh: ${schedule.tuKhoa}\nKhu vực: ${schedule.khuVuc || 'Việt Nam'}\nĐối thủ: ${schedule.doiThu || 'chưa rõ'}\nThương hiệu của mình: ${schedule.thuongHieu || 'chưa rõ'}` },
      ],
    });
    const y = JSON.parse(/\{[\s\S]*\}/.exec(d?.choices?.[0]?.message?.content || '')?.[0] || '{}');
    const tv = (Array.isArray(y.truyVan) ? y.truyVan : []).map((t) => ({ tu: String(t?.tu || '').trim().slice(0, 80), nen: (Array.isArray(t?.nen) ? t.nen : []).filter((n) => nen.includes(n)) }))
      .filter((t) => t.tu && t.nen.length).slice(0, 6);
    // Nền Trung Quốc AI quên đặt truy vấn: dịch từ khoá gốc sang tiếng Trung.
    for (const n of nen.filter((x) => (x === 'douyin' || x === 'kuaishou') && !tv.some((t) => t.nen.includes(x)))) {
      const zh = tv.find((t) => /[\u4e00-\u9fff]/.test(t.tu));
      if (zh) zh.nen.push(n); else tv.push({ tu: await dichTrung(schedule, apiKey), nen: [n] });
    }
    if (tv.length) {
      // Từ khoá gốc của khách luôn được tìm trên các nền tiếng Việt.
      if (viet.length && !tv.some((t) => t.tu.toLowerCase() === schedule.tuKhoa.toLowerCase())) tv.unshift(mac[0]);
      return tv.slice(0, 8);
    }
  } catch { /* AI lỗi: dùng kế hoạch mặc định */ }
  ghi('AI không lập được kế hoạch, tìm theo từ khoá gốc');
  return mac;
}

/** Tìm theo kế hoạch AI trên các nền đã chọn; mỗi kết quả phải khớp từ khoá của chính lượt tìm, rồi xếp theo độ khớp với ngành. */
export async function findVideos(schedule, apiKey, ghi: Log = () => {}) {
  const kh = await plan(schedule, apiKey, ghi);
  const query = kh.map((t) => `${t.tu} (${t.nen.map((n) => PLATFORMS[n].split(' ')[0]).join(', ')})`);
  ghi(`Kế hoạch tìm: ${query.join('; ')}`);
  const thay = new Map(), khop = new Set(), error = [];
  // Khoá chỉ cho vài lệnh chạy cùng lúc: tìm theo hàng 3 luồng, không bắn hết một lượt.
  const job = kh.flatMap((t) => t.nen.map((n) => [t.tu, n]));
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let v; (v = job.shift());) {
      const [tu, n] = v;
      try {
        for (const b of await LAY[n](apiKey, tu)) { thay.set(b.id, b); if (dungTuKhoa(b, tu)) khop.add(b.id); }
      } catch (e) { error.push(`${PLATFORMS[n]} “${tu}”: ${e.message}`); }
    }
  }));
  for (const l of error) ghi(l);
  const off = [...thay.values()], khung = Number(schedule.khung) || 0;
  // Đúng từ của lượt tìm + dính chủ đề chính; không có thì nới dần.
  const lan = [
    () => ganTu(filterByLength(rank(off.filter((b) => khop.has(b.id)), schedule.huong, khung), schedule.doDai), schedule.tuKhoa),
    () => ganTu(filterByLength(rank(off, schedule.huong, khung), schedule.doDai), schedule.tuKhoa),
    () => ganTu(off, schedule.tuKhoa),
  ];
  for (let i = 0; i < lan.length; i++) { const ds = lan[i](); if (ds.length || i === lan.length - 1) return { tong: thay.size, ds: splitEvenly(ds, 30), noi: i, truyVan: query, loi: error }; }
}

/** n chỗ đầu chia đều theo nền tảng (giữ thứ hạng trong từng nền), để TikTok/YouTube không chiếm hết chỗ của nền khác. */
function splitEvenly(ds, n) {
  const theo = new Map(); for (const b of ds) (theo.get(b.nen) || theo.set(b.nen, []).get(b.nen)).push(b);
  const phan = Math.ceil(n / Math.max(1, theo.size)), dau = [];
  for (const l of theo.values()) dau.push(...l.slice(0, phan));
  const chon = new Set(ds.filter((b) => dau.includes(b)).slice(0, n));
  for (const b of ds) { if (chon.size >= n) break; chon.add(b); }
  return [...ds.filter((b) => chon.has(b)), ...ds.filter((b) => !chon.has(b))];
}

/** Trả { bai, thamSo } cho một video, hoặc ném lỗi có câu dễ hiểu. */
export async function research(schedule, apiKey, daDung, ghi) {
  const { tong, ds: hop } = await findVideos(schedule, apiKey, ghi);
  const ds = hop.filter((b) => !daDung.has(b.id));
  ghi(`${tong} video, ${ds.length} đúng từ khoá, hợp khung ngày/độ dài và chưa dựng`);
  const b = schedule.chon ? ds.find((x) => x.id === schedule.chon) || hop.find((x) => x.id === schedule.chon) : ds[0];
  if (!b) throw new Error(schedule.huong === 'trend' ? 'Không có video mới trong 7 ngày cho từ khoá này' : 'Không còn video top chưa dựng');
  ghi(`Chọn: ${b.tieuDe.slice(0, 80)} · ${b.xem} xem · ${b.xemGio} xem/giờ`);

  let comments = [];
  try {
    comments = (await fetchComments(apiKey, b)).map((c) => c.chu.slice(0, 200));
  } catch { /* video tắt bình luận: vẫn dựng theo tiêu đề */ }
  ghi(`${comments.length} bình luận`);

  const d = await callApi(apiKey, '/v1/chat/completions', {
    model: schedule.model || 'gemini-3.8-flash', response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: 'Bạn là người làm nội dung bán hàng Việt Nam. Từ video mẫu và bình luận thật, rút ra nỗi đau khách đang than và góc nội dung cho video mới của doanh nghiệp. Chỉ dùng điều có trong dữ liệu, không bịa số liệu. Trả JSON {"noiDau":"1-3 nỗi đau, mỗi ý một dòng","goc":"2-3 câu góc nội dung: mở bằng nỗi đau, giải pháp là sản phẩm"}.' },
      { role: 'user', content: `Doanh nghiệp/ngành: ${schedule.nganh || schedule.tuKhoa}\n${schedule.moTa ? `Sản phẩm: ${schedule.moTa.slice(0, 1500)}\n` : ''}Video mẫu (${b.xem} xem): ${b.tieuDe}\nBình luận:\n${comments.slice(0, 40).join('\n') || '(không có)'}` },
    ],
  });
  let y: { noiDau?: string; goc?: string } = {};
  try { y = JSON.parse(/\{[\s\S]*\}/.exec(d?.choices?.[0]?.message?.content || '')?.[0] || '{}'); } catch { /* dùng mặc định bên dưới */ }
  const painPoint = String(y.noiDau || '').slice(0, 480);
  ghi(`Nỗi đau: ${painPoint.replace(/\n/g, ' · ') || '(AI không rút được, dựng theo video mẫu)'}`);
  return {
    bai: b,
    thamSo: {
      url: b.link, nen: b.nen === 'tiktok' || b.nen === 'douyin' ? 'tiktok' : 'khac', cheDo: schedule.cheDo || 'tu-dong', kieu: schedule.kieu || 'noi-dau', ai: !!schedule.ai,
      nganh: schedule.nganh || schedule.tuKhoa, noiDau: painPoint || undefined,
      gocNoiDung: [y.goc, `Video mẫu: ${b.tieuDe}`].filter(Boolean).join('\n').slice(0, 1900),
      giong: schedule.giong, xungHo: schedule.xungHo, vanPhong: schedule.vanPhong, thuMuc: schedule.thuMuc,
    },
  };
}

async function fetchComments(apiKey, b) {
  if (b.nen !== 'tiktok' && b.nen !== 'youtube') return [];
  const j = b.nen === 'tiktok' ? await callApi(apiKey, '/v1/tiktok/comments', { aweme_id: b.id, count: 50 }) : await callApi(apiKey, '/v1/youtube/comments', { video_id: b.id.slice(3) });
  return (j?.data?.comments || j?.data?.data?.comments || []).map((c) => ({ chu: String(c.text || c.content || c.comment || '').replace(/\s+/g, ' ').slice(0, 300), thich: so(c.digg_count ?? c.like_count ?? c.likes), bai: b.tieuDe.slice(0, 60) })).filter((c) => c.chu);
}

const EXTRACT_RULES = ' Mọi nhận định về thị trường phải trích số nguồn dạng [n] (nhiều nguồn viết [1][4]) lấy từ danh sách NGUỒN; không có nguồn thì không viết. Không bịa số liệu.';
const REPORT_PROMPT = 'Bạn là trưởng phòng nghiên cứu thị trường, viết báo cáo cho chủ doanh nghiệp. Dùng đúng các mục markdown sau: '
  + '## Tóm tắt (3-5 ý quan trọng nhất), ## Xu hướng đang lên, ## Đối thủ & thương hiệu, ## Khách hàng than gì, '
  + '## Video top đúng ngách (bảng 5-10 dòng, xếp theo lượt xem giảm dần: Video [n] | Nền tảng | Lượt xem | Đánh vào nỗi đau nào (lấy từ mục Khách hàng than gì) | Vì sao chạy: câu mở/góc nội dung; CHỈ lấy video thật sự cùng ngách, bỏ video lạc đề dù nhiều view; ghi rõ nếu không đủ video đúng ngách), '
  + '## Chân dung khách hàng (ai, tuổi/nghề nếu thấy, nhu cầu, rào cản mua), ## Tệp khách hàng nên nhắm (2-4 tệp, mỗi tệp một dòng), '
  + '## Hướng tiếp cận & từ khoá (mỗi tệp: kênh, góc nội dung, 3-5 từ khoá/hashtag), '
  + '## Đề xuất hành động (đánh số theo ưu tiên, mỗi đề xuất ghi việc cụ thể làm trong 7 ngày), ## Rủi ro cần theo dõi.' + EXTRACT_RULES;

/** Báo cáo như trang Nghiên cứu: bình luận 2 video top (TikTok/YouTube) + bảng nguồn đánh số → AI viết markdown. Số [n] trùng thứ tự ds. */
export async function report(schedule, apiKey, ds, ghi: Log = () => {}) {
  const comments = [];
  for (const b of ds.filter((x) => x.nen === 'tiktok' || x.nen === 'youtube').slice(0, 4)) {
    if (comments.length >= 20) break;
    try { comments.push(...await fetchComments(apiKey, b)); } catch { /* video tắt bình luận */ }
  }
  ghi(`${comments.length} bình luận`);
  const nguon = ds.slice(0, 60).map((b, i) => [`[${i + 1}] ${PLATFORMS[b.nen]}`, b.kenh, b.tieuDe.replace(/\s+/g, ' '),
    b.ngay ? `đăng ${new Date(b.ngay).toLocaleDateString('vi-VN')}` : 'không rõ ngày', b.xem ? `xem ${b.xem}` : '', b.xemGio ? `${b.xemGio} xem/giờ` : '', b.thich ? `thích ${b.thich}` : ''].filter(Boolean).join(' | ')).join('\n');
  const bl = comments.slice(0, 60).map((c) => `- "${c.chu}" (${c.thich} thích, bài: ${c.bai})`).join('\n');
  const d = await callApi(apiKey, '/v1/chat/completions', {
    model: schedule.model || 'gemini-3.8-flash',
    messages: [
      { role: 'system', content: REPORT_PROMPT },
      { role: 'user', content: `Doanh nghiệp: ${schedule.tuKhoa}${schedule.thuongHieu ? ` · Thương hiệu của chính người đọc: ${schedule.thuongHieu} (KHÔNG xếp vào đối thủ; nếu nguồn nhắc tới thì ghi là "bạn")` : ''} · Khu vực: ${schedule.khuVuc || 'Việt Nam'} · Đối thủ đã biết: ${schedule.doiThu || 'chưa rõ'}\n`
        + `Hướng: ${schedule.huong === 'trend' ? 'đang lên 7 ngày' : 'top'}\n\nNGUỒN:\n${nguon}`
        + (schedule.taiLieu ? `\n\nTÀI LIỆU CỦA CHÍNH DOANH NGHIỆP (chỉ dùng cho Đề xuất hành động và Hướng tiếp cận, ghi "(theo tài liệu của bạn)"):\n${schedule.taiLieu.slice(0, 6000)}` : '')
        + (bl ? `\n\nBÌNH LUẬN KHÁCH (trích từ video top, dẫn bằng số nguồn của video đó):\n${bl}` : '') },
    ],
  });
  return { chu: String(d?.choices?.[0]?.message?.content || '').trim(), binhLuan: comments.length };
}
