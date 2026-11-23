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

async function goi(khoa: string, duong: string, than: object): Promise<ApiResponse> {
  const han = duong === '/v1/chat/completions' ? 1200000 : 120000;
  const buf = Buffer.from(JSON.stringify(than));
  const { status, text } = await new Promise<{ status: number; text: string }>((ok, loi) => {
    const ra = https.request(API + duong, { method: 'POST', headers: { 'x-api-key': khoa, 'Content-Type': 'application/json', 'Content-Length': buf.length }, timeout: han }, (r) => {
      const a = []; r.on('data', (c) => a.push(c)); r.on('end', () => ok({ status: r.statusCode || 0, text: Buffer.concat(a).toString() })); r.on('error', loi);
    });
    ra.on('timeout', () => ra.destroy(new Error(`${duong} quá ${han / 60000} phút`)));
    ra.on('error', loi); ra.end(buf);
  });
  let j: ApiResponse = {}; try { j = JSON.parse(text); } catch {}
  if (status < 200 || status >= 300) throw new Error(j?.error?.message || `${duong} lỗi ${status}`);
  return j;
}

const so = (x) => Number(x) || 0;
function cham(b) {
  const gio = b.ngay ? Math.max(1, (Date.now() - b.ngay) / 3.6e6) : 0;
  return { anh: '', ...b, xemGio: gio && b.xem ? Math.round(b.xem / gio) : 0 };
}
/** "4 weeks ago", "3 giờ trước" → mốc ms (ước). */
function docTuoi(s) {
  const m = /(\d+)\s*(second|minute|hour|day|week|month|year|giây|phút|giờ|ngày|tuần|tháng|năm)/i.exec(s || '');
  if (!m) return null;
  const don = { second: 1e3, giây: 1e3, minute: 6e4, phút: 6e4, hour: 3.6e6, giờ: 3.6e6, day: 8.64e7, ngày: 8.64e7, week: 6.048e8, tuần: 6.048e8, month: 2.592e9, tháng: 2.592e9, year: 3.1536e10, năm: 3.1536e10 };
  return Date.now() - Number(m[1]) * don[m[2].toLowerCase()];
}
function docDoDai(x) {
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
export const NEN = { tiktok: 'TikTok', youtube: 'YouTube', instagram: 'Instagram Reels', douyin: 'Douyin (Trung Quốc)', kuaishou: 'Kuaishou (Trung Quốc)' };
const LAY = {
  tiktok: async (k, tu) => ((await goi(k, '/v1/tiktok/search', { keyword: tu }))?.data?.search_item_list || []).map((x) => x.aweme_info).filter(Boolean).map((a) => aweme(a, 'tiktok')),
  douyin: async (k, tu) => (((d) => d?.data || d?.aweme_list?.map((a) => ({ aweme_info: a })) || [])((await goi(k, '/v1/douyin/search', { keyword: tu }))?.data)).map((x) => x.aweme_info).filter(Boolean).map((a) => aweme(a, 'douyin')),
  youtube: async (k, tu) => ((await goi(k, '/v1/youtube/search', { keyword: tu }))?.data?.videos || []).map((v) => cham({
    id: 'yt-' + v.video_id, nen: 'youtube', tieuDe: v.title || '', kenh: v.author || '', link: `https://www.youtube.com/watch?v=${v.video_id}`,
    ngay: docTuoi(v.published_time), xem: so(v.number_of_views), thich: 0, binhLuan: 0,
    giay: so(v.length_seconds) || docDoDai(v.length_text || v.video_length || v.duration) || null, anh: `https://i.ytimg.com/vi/${v.video_id}/hqdefault.jpg`,
  })),
  instagram: async (k, tu) => ((await goi(k, '/v1/instagram/search', { keyword: tu }))?.data?.data?.items || []).filter((m) => m.code).map((m) => cham({
    id: 'ig-' + m.code, nen: 'instagram', tieuDe: String(m.caption?.text || '').slice(0, 200), kenh: m.user?.username || '',
    link: `https://www.instagram.com/reel/${m.code}/`, ngay: m.taken_at ? m.taken_at * 1000 : null,
    xem: so(m.play_count), thich: so(m.like_count), binhLuan: so(m.comment_count), giay: so(m.video_duration) || null,
  })),
  kuaishou: async (k, tu) => ((await goi(k, '/v1/kuaishou/search', { keyword: tu }))?.data?.mixFeeds || []).map((x) => x.feed).filter((f) => f?.photo_id).map((f) => {
    const ma = /photoId=([^&]+)/.exec(f.share_info || '')?.[1];
    return cham({
      id: 'ks-' + f.photo_id, nen: 'kuaishou', tieuDe: String(f.caption || '').slice(0, 200), kenh: f.user_name || '',
      link: ma ? `https://www.kuaishou.com/short-video/${ma}` : 'https://www.kuaishou.com', ngay: so(f.timestamp) || null,
      xem: so(f.view_count), thich: so(f.like_count), binhLuan: so(f.comment_count), giay: null,
    });
  }),
};

const boDau = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'd').toLowerCase();
const TU_RONG = new Set(['va', 'cho', 'cua', 'la', 'cac', 'nhung', 'voi', 'the', 'and', 'for', 'of', 'to', 'in', 'a', 'an', 'nao', 'gi', 'co', 'khong', 'nen']);
/** Cùng luật với trang Nghiên cứu: nguồn hay trả bài hot không dính từ khoá, giữ bài có ≥ một nửa số từ. */
/** Số từ khoá có trong tiêu đề/kênh; -1 khi không đo được (từ khoá chữ Hán hoặc toàn từ rỗng). */
function diemTu(b, tu) {
  if (/[\u3400-\u9fff]/.test(tu)) return -1;
  const ds = boDau(tu).split(/[^a-z0-9]+/).filter((t) => t && !TU_RONG.has(t));
  if (!ds.length) return -1;
  const chu = ' ' + boDau(b.tieuDe + ' ' + b.kenh).replace(/[^a-z0-9]+/g, ' ') + ' ';
  return ds.filter((t) => chu.includes(' ' + t + ' ') || (t.length >= 4 && chu.includes(t))).length;
}
export function dungTuKhoa(b, tu) {
  const d = diemTu(b, tu);
  return d < 0 || d >= Math.ceil(boDau(tu).split(/[^a-z0-9]+/).filter((t) => t && !TU_RONG.has(t)).length / 2);
}
/** Giữ video khớp ít nhất 1 từ, khớp nhiều từ đứng trước, cùng điểm thì nhiều xem trước. */
const TRUNG = new Set(['douyin', 'kuaishou']);
// Video Douyin/Kuaishou đã khớp truy vấn tiếng Trung lúc tìm; tiêu đề tiếng Trung không so được với từ khoá tiếng Việt.
const ganTu = (ds, tu) => ds.map((b) => [TRUNG.has(b.nen) ? 1 : diemTu(b, tu), b]).filter(([d]) => d !== 0).sort((x, y) => y[0] - x[0] || y[1].xem - x[1].xem).map(([, b]) => b);
/** ngan < 60s, vua 60–180s, dai > 180s; bài không rõ độ dài vẫn giữ. */
export const locDoDai = (ds, d) => (!d || d === 'all' ? ds : ds.filter((b) => b.giay == null || (d === 'ngan' ? b.giay < 60 : d === 'vua' ? b.giay >= 60 && b.giay <= 180 : b.giay > 180)));

/** Cùng luật với trang Nghiên cứu: top = nhiều xem nhất trong khung (mặc định 90 ngày), trend = 7 ngày, xếp theo xem/giờ. */
export function xepHang(ds, huong, khung) {
  const tuoi = (b) => (b.ngay ? Date.now() - b.ngay : Infinity);
  if (huong === 'trend') return ds.filter((b) => tuoi(b) <= Math.min(7, khung || 7) * NGAY).sort((a, b) => b.xemGio - a.xemGio);
  return ds.filter((b) => tuoi(b) <= (khung || 90) * NGAY).sort((a, b) => b.xem - a.xem);
}

const HE_KE_HOACH = 'Bạn lập kế hoạch nghiên cứu thị trường Việt Nam. Trả về DUY NHẤT JSON dạng '
  + '{"truyVan":[{"tu":"từ khoá","nen":["tiktok","youtube"]}]}. nen chỉ lấy trong danh sách nền tảng được dùng. '
  + 'Từ khoá tiếng Việt, RIÊNG douyin và kuaishou phải là một truy vấn riêng với từ khoá tiếng Trung giản thể (vd máy lọc nước → 净水器), instagram nên dùng từ tiếng Anh. '
  + 'Mỗi nền tảng được dùng phải có ít nhất 1 truy vấn. Tối đa 6 truy vấn: 1-2 về thị trường/đối thủ, còn lại tìm NỖI ĐAU khách theo nhiều cách khác nhau (review, phàn nàn, có nên mua, so sánh, lỗi hay gặp, giá). '
  + 'Từ khoá ngắn 2-5 chữ đúng như khách hàng tự gõ.';
async function dichTrung(lich, khoa) {
  const d = await goi(khoa, '/v1/chat/completions', { model: lich.model || 'gemini-3.8-flash', messages: [{ role: 'user', content: `Dịch sang từ khoá tìm kiếm tiếng Trung giản thể, 2-6 chữ, chỉ trả từ khoá: ${lich.tuKhoa}` }] });
  return String(d?.choices?.[0]?.message?.content || '').trim().split('\n')[0].slice(0, 40) || lich.tuKhoa;
}
const nenCua = (lich) => { const n = (Array.isArray(lich.nen) ? lich.nen : []).filter((x) => LAY[x]); return n.length ? n : ['tiktok']; };

/** Cùng cách trang Nghiên cứu: AI đọc ngành/khu vực/đối thủ/tài liệu rồi đặt truy vấn cho từng nền tảng. */
async function keHoach(lich, khoa, ghi) {
  const nen = nenCua(lich);
  const viet = nen.filter((n) => n !== 'douyin' && n !== 'kuaishou');
  const mac = [{ tu: lich.tuKhoa, nen: viet.length ? viet : nen }];
  try {
    const d = await goi(khoa, '/v1/chat/completions', {
      model: lich.model || 'gemini-3.8-flash', response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: HE_KE_HOACH },
        { role: 'user', content: `Nền tảng được dùng: ${nen.join(', ')}\nHướng: ${lich.huong === 'trend' ? 'video mới 7 ngày đang lên' : 'video nhiều xem nhất'}\n${lich.taiLieu ? `Tài liệu doanh nghiệp (trích):\n${lich.taiLieu.slice(0, 6000)}\n` : ''}Kinh doanh: ${lich.tuKhoa}\nKhu vực: ${lich.khuVuc || 'Việt Nam'}\nĐối thủ: ${lich.doiThu || 'chưa rõ'}\nThương hiệu của mình: ${lich.thuongHieu || 'chưa rõ'}` },
      ],
    });
    const y = JSON.parse(/\{[\s\S]*\}/.exec(d?.choices?.[0]?.message?.content || '')?.[0] || '{}');
    const tv = (Array.isArray(y.truyVan) ? y.truyVan : []).map((t) => ({ tu: String(t?.tu || '').trim().slice(0, 80), nen: (Array.isArray(t?.nen) ? t.nen : []).filter((n) => nen.includes(n)) }))
      .filter((t) => t.tu && t.nen.length).slice(0, 6);
    // Nền Trung Quốc AI quên đặt truy vấn: dịch từ khoá gốc sang tiếng Trung.
    for (const n of nen.filter((x) => (x === 'douyin' || x === 'kuaishou') && !tv.some((t) => t.nen.includes(x)))) {
      const zh = tv.find((t) => /[\u4e00-\u9fff]/.test(t.tu));
      if (zh) zh.nen.push(n); else tv.push({ tu: await dichTrung(lich, khoa), nen: [n] });
    }
    if (tv.length) {
      // Từ khoá gốc của khách luôn được tìm trên các nền tiếng Việt.
      if (viet.length && !tv.some((t) => t.tu.toLowerCase() === lich.tuKhoa.toLowerCase())) tv.unshift(mac[0]);
      return tv.slice(0, 8);
    }
  } catch { /* AI lỗi: dùng kế hoạch mặc định */ }
  ghi('AI không lập được kế hoạch, tìm theo từ khoá gốc');
  return mac;
}

/** Tìm theo kế hoạch AI trên các nền đã chọn; mỗi kết quả phải khớp từ khoá của chính lượt tìm, rồi xếp theo độ khớp với ngành. */
export async function timVideo(lich, khoa, ghi: Log = () => {}) {
  const kh = await keHoach(lich, khoa, ghi);
  const truyVan = kh.map((t) => `${t.tu} (${t.nen.map((n) => NEN[n].split(' ')[0]).join(', ')})`);
  ghi(`Kế hoạch tìm: ${truyVan.join('; ')}`);
  const thay = new Map(), khop = new Set(), loi = [];
  // Khoá chỉ cho vài lệnh chạy cùng lúc: tìm theo hàng 3 luồng, không bắn hết một lượt.
  const viec = kh.flatMap((t) => t.nen.map((n) => [t.tu, n]));
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let v; (v = viec.shift());) {
      const [tu, n] = v;
      try {
        for (const b of await LAY[n](khoa, tu)) { thay.set(b.id, b); if (dungTuKhoa(b, tu)) khop.add(b.id); }
      } catch (e) { loi.push(`${NEN[n]} “${tu}”: ${e.message}`); }
    }
  }));
  for (const l of loi) ghi(l);
  const tat = [...thay.values()], khung = Number(lich.khung) || 0;
  // Đúng từ của lượt tìm + dính chủ đề chính; không có thì nới dần.
  const lan = [
    () => ganTu(locDoDai(xepHang(tat.filter((b) => khop.has(b.id)), lich.huong, khung), lich.doDai), lich.tuKhoa),
    () => ganTu(locDoDai(xepHang(tat, lich.huong, khung), lich.doDai), lich.tuKhoa),
    () => ganTu(tat, lich.tuKhoa),
  ];
  for (let i = 0; i < lan.length; i++) { const ds = lan[i](); if (ds.length || i === lan.length - 1) return { tong: thay.size, ds: chiaDeu(ds, 30), noi: i, truyVan, loi }; }
}

/** n chỗ đầu chia đều theo nền tảng (giữ thứ hạng trong từng nền), để TikTok/YouTube không chiếm hết chỗ của nền khác. */
function chiaDeu(ds, n) {
  const theo = new Map(); for (const b of ds) (theo.get(b.nen) || theo.set(b.nen, []).get(b.nen)).push(b);
  const phan = Math.ceil(n / Math.max(1, theo.size)), dau = [];
  for (const l of theo.values()) dau.push(...l.slice(0, phan));
  const chon = new Set(ds.filter((b) => dau.includes(b)).slice(0, n));
  for (const b of ds) { if (chon.size >= n) break; chon.add(b); }
  return [...ds.filter((b) => chon.has(b)), ...ds.filter((b) => !chon.has(b))];
}

/** Trả { bai, thamSo } cho một video, hoặc ném lỗi có câu dễ hiểu. */
export async function nghienCuu(lich, khoa, daDung, ghi) {
  const { tong, ds: hop } = await timVideo(lich, khoa, ghi);
  const ds = hop.filter((b) => !daDung.has(b.id));
  ghi(`${tong} video, ${ds.length} đúng từ khoá, hợp khung ngày/độ dài và chưa dựng`);
  const b = lich.chon ? ds.find((x) => x.id === lich.chon) || hop.find((x) => x.id === lich.chon) : ds[0];
  if (!b) throw new Error(lich.huong === 'trend' ? 'Không có video mới trong 7 ngày cho từ khoá này' : 'Không còn video top chưa dựng');
  ghi(`Chọn: ${b.tieuDe.slice(0, 80)} · ${b.xem} xem · ${b.xemGio} xem/giờ`);

  let binhLuan = [];
  try {
    binhLuan = (await layBinhLuan(khoa, b)).map((c) => c.chu.slice(0, 200));
  } catch { /* video tắt bình luận: vẫn dựng theo tiêu đề */ }
  ghi(`${binhLuan.length} bình luận`);

  const d = await goi(khoa, '/v1/chat/completions', {
    model: lich.model || 'gemini-3.8-flash', response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: 'Bạn là người làm nội dung bán hàng Việt Nam. Từ video mẫu và bình luận thật, rút ra nỗi đau khách đang than và góc nội dung cho video mới của doanh nghiệp. Chỉ dùng điều có trong dữ liệu, không bịa số liệu. Trả JSON {"noiDau":"1-3 nỗi đau, mỗi ý một dòng","goc":"2-3 câu góc nội dung: mở bằng nỗi đau, giải pháp là sản phẩm"}.' },
      { role: 'user', content: `Doanh nghiệp/ngành: ${lich.nganh || lich.tuKhoa}\n${lich.moTa ? `Sản phẩm: ${lich.moTa.slice(0, 1500)}\n` : ''}Video mẫu (${b.xem} xem): ${b.tieuDe}\nBình luận:\n${binhLuan.slice(0, 40).join('\n') || '(không có)'}` },
    ],
  });
  let y: { noiDau?: string; goc?: string } = {};
  try { y = JSON.parse(/\{[\s\S]*\}/.exec(d?.choices?.[0]?.message?.content || '')?.[0] || '{}'); } catch { /* dùng mặc định bên dưới */ }
  const noiDau = String(y.noiDau || '').slice(0, 480);
  ghi(`Nỗi đau: ${noiDau.replace(/\n/g, ' · ') || '(AI không rút được, dựng theo video mẫu)'}`);
  return {
    bai: b,
    thamSo: {
      url: b.link, nen: b.nen === 'tiktok' || b.nen === 'douyin' ? 'tiktok' : 'khac', cheDo: lich.cheDo || 'tu-dong', kieu: lich.kieu || 'noi-dau', ai: !!lich.ai,
      nganh: lich.nganh || lich.tuKhoa, noiDau: noiDau || undefined,
      gocNoiDung: [y.goc, `Video mẫu: ${b.tieuDe}`].filter(Boolean).join('\n').slice(0, 1900),
      giong: lich.giong, xungHo: lich.xungHo, vanPhong: lich.vanPhong, thuMuc: lich.thuMuc,
    },
  };
}

async function layBinhLuan(khoa, b) {
  if (b.nen !== 'tiktok' && b.nen !== 'youtube') return [];
  const j = b.nen === 'tiktok' ? await goi(khoa, '/v1/tiktok/comments', { aweme_id: b.id, count: 50 }) : await goi(khoa, '/v1/youtube/comments', { video_id: b.id.slice(3) });
  return (j?.data?.comments || j?.data?.data?.comments || []).map((c) => ({ chu: String(c.text || c.content || c.comment || '').replace(/\s+/g, ' ').slice(0, 300), thich: so(c.digg_count ?? c.like_count ?? c.likes), bai: b.tieuDe.slice(0, 60) })).filter((c) => c.chu);
}

const LUAT_TRICH = ' Mọi nhận định về thị trường phải trích số nguồn dạng [n] (nhiều nguồn viết [1][4]) lấy từ danh sách NGUỒN; không có nguồn thì không viết. Không bịa số liệu.';
const HE_BAO_CAO = 'Bạn là trưởng phòng nghiên cứu thị trường, viết báo cáo cho chủ doanh nghiệp. Dùng đúng các mục markdown sau: '
  + '## Tóm tắt (3-5 ý quan trọng nhất), ## Xu hướng đang lên, ## Đối thủ & thương hiệu, ## Khách hàng than gì, '
  + '## Video top đúng ngách (bảng 5-10 dòng, xếp theo lượt xem giảm dần: Video [n] | Nền tảng | Lượt xem | Đánh vào nỗi đau nào (lấy từ mục Khách hàng than gì) | Vì sao chạy: câu mở/góc nội dung; CHỈ lấy video thật sự cùng ngách, bỏ video lạc đề dù nhiều view; ghi rõ nếu không đủ video đúng ngách), '
  + '## Chân dung khách hàng (ai, tuổi/nghề nếu thấy, nhu cầu, rào cản mua), ## Tệp khách hàng nên nhắm (2-4 tệp, mỗi tệp một dòng), '
  + '## Hướng tiếp cận & từ khoá (mỗi tệp: kênh, góc nội dung, 3-5 từ khoá/hashtag), '
  + '## Đề xuất hành động (đánh số theo ưu tiên, mỗi đề xuất ghi việc cụ thể làm trong 7 ngày), ## Rủi ro cần theo dõi.' + LUAT_TRICH;

/** Báo cáo như trang Nghiên cứu: bình luận 2 video top (TikTok/YouTube) + bảng nguồn đánh số → AI viết markdown. Số [n] trùng thứ tự ds. */
export async function baoCao(lich, khoa, ds, ghi: Log = () => {}) {
  const binhLuan = [];
  for (const b of ds.filter((x) => x.nen === 'tiktok' || x.nen === 'youtube').slice(0, 4)) {
    if (binhLuan.length >= 20) break;
    try { binhLuan.push(...await layBinhLuan(khoa, b)); } catch { /* video tắt bình luận */ }
  }
  ghi(`${binhLuan.length} bình luận`);
  const nguon = ds.slice(0, 60).map((b, i) => [`[${i + 1}] ${NEN[b.nen]}`, b.kenh, b.tieuDe.replace(/\s+/g, ' '),
    b.ngay ? `đăng ${new Date(b.ngay).toLocaleDateString('vi-VN')}` : 'không rõ ngày', b.xem ? `xem ${b.xem}` : '', b.xemGio ? `${b.xemGio} xem/giờ` : '', b.thich ? `thích ${b.thich}` : ''].filter(Boolean).join(' | ')).join('\n');
  const bl = binhLuan.slice(0, 60).map((c) => `- "${c.chu}" (${c.thich} thích, bài: ${c.bai})`).join('\n');
  const d = await goi(khoa, '/v1/chat/completions', {
    model: lich.model || 'gemini-3.8-flash',
    messages: [
      { role: 'system', content: HE_BAO_CAO },
      { role: 'user', content: `Doanh nghiệp: ${lich.tuKhoa}${lich.thuongHieu ? ` · Thương hiệu của chính người đọc: ${lich.thuongHieu} (KHÔNG xếp vào đối thủ; nếu nguồn nhắc tới thì ghi là "bạn")` : ''} · Khu vực: ${lich.khuVuc || 'Việt Nam'} · Đối thủ đã biết: ${lich.doiThu || 'chưa rõ'}\n`
        + `Hướng: ${lich.huong === 'trend' ? 'đang lên 7 ngày' : 'top'}\n\nNGUỒN:\n${nguon}`
        + (lich.taiLieu ? `\n\nTÀI LIỆU CỦA CHÍNH DOANH NGHIỆP (chỉ dùng cho Đề xuất hành động và Hướng tiếp cận, ghi "(theo tài liệu của bạn)"):\n${lich.taiLieu.slice(0, 6000)}` : '')
        + (bl ? `\n\nBÌNH LUẬN KHÁCH (trích từ video top, dẫn bằng số nguồn của video đó):\n${bl}` : '') },
    ],
  });
  return { chu: String(d?.choices?.[0]?.message?.content || '').trim(), binhLuan: binhLuan.length };
}
