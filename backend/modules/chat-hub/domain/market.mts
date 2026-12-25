import { recordAiUsage } from "../../../infrastructure/ai-usage.js";
import { asError } from "../../../infrastructure/errors.js";
import type { Task } from "../types.mjs";
import { http } from "../lib/http.mjs";
import type { BusinessProfile } from "./business-profile.mjs";
// Nghiên cứu thị trường: gom dữ liệu thật từ mạng xã hội qua API RevidAPI (5 credit/lượt), rút gọn thành chữ,
// giao AI Marketing phân tích. Báo cáo luôn chờ chủ duyệt; duyệt xong thì AI Điều hành chia việc cho các phòng.
// Không tự đăng bình luận: AI chỉ soạn câu trả lời mẫu, người thật đăng sau khi chủ duyệt.
const OPS_DB = "revidapi-operations";
export const MARKET_REPORT_TITLE = "Nghiên cứu thị trường";

// Bình luận đang hỏi mua: đánh dấu để Bán hàng lọc ra khách tiềm năng.
const BUYING_INTENT = /giá|bao nhiêu|bn\b|địa chỉ|ở đâu|chỗ nào|ship|giao|inbox|\bib\b|đặt|order|còn không|có quán|bên .* k/i;
const commentLine = (t: string, likes: number) => `- ${BUYING_INTENT.test(t) ? "[HỎI MUA] " : ""}[${likes ?? 0} thích] ${(t || "").replace(/\s+/g, " ").slice(0, 140)}`;

async function callApi(key: string, path: string, body: Record<string, any>) {
  await recordAiUsage("market", "RevidAPI", "", "api_calls", 1);
  const r = await http.post("https://revidapi.com" + path, body, { headers: { authorization: "Bearer " + key }, timeout: 60e3 });
  if (r.status >= 400) throw new Error(`${path} HTTP ${r.status}`);
  const j = r.data;
  return j.data || j;
}

/** Một đợt gom: ~3 lượt tìm TikTok + bình luận 4 video nhiều tương tác + hashtag đang lên + TikTok Shop ≈ 9 lượt. */
export async function gatherMarketData(key: string, profile: BusinessProfile) {
  const sections: string[] = [], usage = { calls: 0 };
  const g = async (d: string, t: Record<string, any>) => { usage.calls++; return callApi(key, d, t); };
  const video: Record<string, any>[] = [];
  for (const k of profile.searchKeywords) {
    try {
      const d = await g("/v1/tiktok/search", { keyword: k });
      const list = (d.search_item_list || []).map((x: Record<string, any>) => x.aweme_info).filter(Boolean);
      sections.push(`## TikTok tìm "${k}" (${list.length} video)\n` + list.slice(0, 8).map((a: Record<string, any>) => `- @${a.author?.unique_id} | ${a.statistics?.play_count} xem | ${a.statistics?.comment_count} bình luận | ${(a.desc || "").replace(/\s+/g, " ").slice(0, 110)}`).join("\n"));
      video.push(...list);
    } catch (caught) { const e = asError(caught); sections.push(`## TikTok "${k}": lỗi ${e.message}`); }
  }
  const top = [...new Map(video.map((a) => [a.aweme_id, a])).values()].sort((a, b) => (b.statistics?.comment_count || 0) - (a.statistics?.comment_count || 0)).slice(0, 4);
  for (const a of top) {
    try {
      const d = await g("/v1/tiktok/comments", { aweme_id: a.aweme_id });
      sections.push(`## Bình luận video @${a.author?.unique_id} (${a.statistics?.play_count} xem): ${(a.desc || "").slice(0, 60)}\n` + (d.comments || []).slice(0, 20).map((c: {text: string; digg_count: number}) => commentLine(c.text, c.digg_count)).join("\n"));
    } catch (caught) { const e = asError(caught); sections.push(`## Bình luận ${a.aweme_id}: lỗi ${e.message}`); }
  }
  // Theo dõi kênh đối thủ: 2 bài mới nhất mỗi kênh + bình luận khách để lại.
  for (const u of profile.competitors) {
    try {
      const k = await g("/v1/tiktok/channel", { username: u });
      const posts = (k.items || []).slice(0, 2);
      sections.push(`## Kênh đối thủ @${u} (${k.count ?? posts.length} bài gần đây)\n` + (k.items || []).slice(0, 6).map((b: { title: string }) => `- ${(b.title || "").replace(/\s+/g, " ").slice(0, 110)}`).join("\n"));
      for (const b of posts) {
        const id = (b.url || "").match(/\/(?:video|photo)\/(\d+)/)?.[1]; if (!id) continue;
        const d = await g("/v1/tiktok/comments", { aweme_id: id });
        sections.push(`## Bình luận bài @${u}: ${(b.title || "").slice(0, 60)}\n` + (d.comments || []).slice(0, 15).map((c: {text: string; digg_count: number}) => commentLine(c.text, c.digg_count)).join("\n"));
      }
    } catch (caught) { const e = asError(caught); sections.push(`## Đối thủ @${u}: lỗi ${e.message}`); }
  }
  const igKeyword = profile.searchKeywords[0];
  try {
    const d = await g("/v1/instagram/search", { keyword: igKeyword });
    const list = (d.data?.items || []).sort((a: { comment_count: number }, b: { comment_count: number }) => (b.comment_count || 0) - (a.comment_count || 0));
    sections.push(`## Instagram "${igKeyword}" (${list.length} bài)\n` + list.slice(0, 8).map((a: Record<string, any>) => `- @${a.user?.username} | ${a.comment_count ?? 0} bình luận | ${(a.caption?.text || "").replace(/\s+/g, " ").slice(0, 100)}`).join("\n"));
    for (const a of list.slice(0, 2)) {
      const c = await g("/v1/instagram/comments", { code: a.code });
      sections.push(`## Bình luận Instagram @${a.user?.username}\n` + (c.data?.items || []).filter((x: { is_created_by_media_owner: boolean }) => !x.is_created_by_media_owner).slice(0, 15).map((x: { text: string; comment_like_count: number }) => commentLine(x.text, x.comment_like_count)).join("\n"));
    }
  } catch (caught) { const e = asError(caught); sections.push(`## Instagram: lỗi ${e.message}`); }
  try {
    const d = await g("/v1/tiktok/ads/hashtags", { period: 7 });
    sections.push(`## Hashtag đang lên ở Việt Nam 7 ngày (toàn TikTok, không riêng ngành ${profile.industry} — chỉ dùng nếu bắt trend được)\n` + (d.items || []).slice(0, 15).map((h: { hashtagName: string; publishCnt: number }) => `- #${h.hashtagName} | ${h.publishCnt} bài`).join("\n"));
  } catch (caught) { const e = asError(caught); sections.push(`## Hashtag: lỗi ${e.message}`); }
  try {
    const d = await g("/v1/tiktokshop/search", { keyword: profile.industry });
    const list = d.data?.products || d.products || [];
    sections.push(`## TikTok Shop "${profile.industry}"\n` + list.slice(0, 10).map((p: Record<string, any>) => `- ${(p.title || "").slice(0, 80)} | giá ${p.product_price_info?.sale_price_format || "?"}đ | đã bán ${p.sold_info?.sold_count ?? "?"} | ${p.seller_info?.shop_name || ""}`).join("\n"));
  } catch (caught) { const e = asError(caught); sections.push(`## TikTok Shop: lỗi ${e.message}`); }
  return { text: sections.join("\n\n"), calls: usage.calls };
}

const analysisBrief = (profile: BusinessProfile) => `Phân tích dữ liệu thị trường bên dưới (lấy thật từ mạng xã hội hôm nay) cho ${profile.name} (ngành ${profile.industry}), đối chiếu với số bán của cửa hàng. Báo cáo gồm:
1. Nhu cầu khách: khách khen gì, chê gì, hỏi gì nhiều nhất (dẫn đúng bình luận).
2. Xu hướng và đối thủ: tiệm nào đang hút tương tác, vì sao, giá họ đang bán.
3. Khách tiềm năng: mọi bình luận gắn [HỎI MUA] và câu tương tự (ghi nền tảng + kênh + câu bình luận), kể cả khách đang hỏi ở kênh đối thủ.
4. 5 bình luận mẫu cửa hàng có thể đăng dưới video liên quan — lịch sự, không chê đối thủ, không spam. Chỉ là bản nháp chờ chủ duyệt.
5. Đề xuất việc cụ thể cho từng phòng (bán hàng, kho/sản xuất, marketing, kế toán) kèm con số.
Chỉ dùng dữ liệu có ở đây, không bịa. Không tạo congViec trong lượt này — chủ duyệt báo cáo xong mới chia việc.`;

/** Nhịp nghiên cứu: gom dữ liệu → việc cho AI Marketing. Báo cáo đã được chủ duyệt → việc cho AI Điều hành chia phòng. */
export async function runMarketResearch({ erp, apiKey: key, report, intervalMinutes: minutes, profile }: { erp: import("./erp.mjs").Erp; apiKey: string; profile?: BusinessProfile | null; report?: (channel: string, error: string) => void; intervalMinutes: number }) {
  const tasks = await erp.readAll<Task>(OPS_DB, "tasks"), timestamp = Date.now(), updates: Task[] = [];
  for (const v of tasks) if (v.marketResearch && v.status === "completed" && !v.assigned) {
    updates.push({ ...v, assigned: timestamp });
    updates.push({ id: `tt-chia-${v.id}`, projectId: "", name: "Chia việc theo báo cáo thị trường chủ đã duyệt", assigneeId: "ai-operations", status: "todo", priority: "high", createdAt: timestamp, aiBudget: 10,
      deadline: new Date(timestamp + 2 * 864e5).toISOString().slice(0, 10),
      description: `Chủ đã duyệt báo cáo dưới đây. Chia thành việc cụ thể cho từng phòng AI (giaoCho), mỗi việc có con số và hạn. Bình luận mẫu thì giao Bán hàng chuẩn bị, người thật đăng.\n\n${v.description}` });
  }
  if (updates.length) {
    await erp.writeMany(updates.map((v) => ({ db: OPS_DB, store: "tasks", id: v.id, v })), "thi-truong");
    updates.length = 0;
  }
  const last = Math.max(0, ...tasks.filter((v) => v.marketResearch).map((v) => v.createdAt || 0));
  // Chưa khai hồ sơ doanh nghiệp (ngành + từ khoá) thì không gọi API: tránh tốn credit và báo cáo sai ngành.
  if (timestamp - last >= minutes * 60e3 && key && profile?.searchKeywords.length) {
    const { text, calls } = await gatherMarketData(key, profile);
    const since = new Date(timestamp - 30 * 864e5).toISOString().slice(0, 10), sold: Record<string, {quantity: number; amount: number}> = {};
    for (const d of await erp.readAll("revidapi-erp", "orders")) if (d.status === "completed" && d.date >= since) for (const x of d.lines) { const o = sold[x.productId] = sold[x.productId] || { quantity: 0, amount: 0 }; o.quantity += x.quantity; o.amount += x.quantity * x.price; }
    const shopSales = "## Số bán 30 ngày (mã | tên | giá bán | đã bán | doanh thu)\n" + (await erp.readAll("revidapi-erp", "products")).filter((s) => s.salePrice)
      .map((s) => `${s.code} | ${s.name} | ${s.salePrice} | ${sold[s.id]?.quantity || 0} | ${sold[s.id]?.amount || 0}`).join("\n");
    const id = `tt-${timestamp.toString(36)}`, hour = new Date(timestamp).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    await erp.writeMany([{ db: OPS_DB, store: "documents", id: `tl-${id}`, v: { id: `tl-${id}`, folder: "Thị trường", name: `Dữ liệu mạng xã hội ${hour}`, content: text, updatedAt: timestamp } }], "thi-truong");
    updates.push({ id, projectId: "", name: `${MARKET_REPORT_TITLE} ${hour}`, assigneeId: "ai-marketing", status: "todo", priority: "high", createdAt: timestamp, aiBudget: 4, marketResearch: true, marketCalls: calls,
      deadline: new Date(timestamp + 864e5).toISOString().slice(0, 10), description: `${analysisBrief(profile)}\n\n---\n${shopSales}\n\n${text}` });
    report?.("thi-truong", `Đã gom dữ liệu thị trường: ${calls} lượt API`);
  }
  if (updates.length) await erp.writeMany(updates.map((v) => ({ db: OPS_DB, store: "tasks", id: v.id, v })), "thi-truong");
}
