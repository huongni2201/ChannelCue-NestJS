import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { KnowledgeBase, openKnowledgeBase } from "./domain/knowledge-base.mjs";
import { foldText } from "./lib/text.mjs";
import { Inbox } from "./domain/inbox.mjs";
import { openJournal } from "./domain/journal.mjs";
import { openTickets } from "./domain/tickets.mjs";
import { openReminded } from "./domain/reminded.mjs";
import { Erp } from "./domain/erp.mjs";
import { ReplyEngine } from "./domain/reply-engine.mjs";
import { AiStaff } from "./domain/ai-staff.mjs";
import { scheduleOwnerReport } from "./domain/owner-report.mjs";
import { OpsAdvisor } from "./domain/ops-advisor.mjs";
import { schedulePosts } from "./domain/post-scheduler.mjs";
import { createBrowserPool } from "./lib/browser.mjs";
import { ConfigStore } from "./config.mjs";
import { ChannelRegistry } from "./channels/registry.mjs";
import { ZaloPersonal } from "./channels/zalo-personal.mjs";
import { ZaloOA } from "./channels/zalo-oa.mjs";
import { FacebookPage } from "./channels/facebook-page.mjs";
import { Telegram } from "./channels/telegram.mjs";
import { WebChat } from "./channels/web-chat.mjs";
import { SessionStore, LoginThrottle } from "./http/auth.mjs";
import { createTunnelState, startQuickTunnel } from "./tunnel/cloudflared.mjs";
import { CustomDomainSetup } from "./tunnel/custom-domain.mjs";

// Dựng và nối mọi service của Kênh Chat; thứ tự khởi tạo giữ y như bản server.mts cũ.
export async function bootstrap() {

  const GOC = path.resolve(import.meta.dirname, "..");
  const DATA = process.env.KENH_DATA || path.join(GOC, "data");
  const CONG = Number(process.env.CONG || 8790);
  // Qua đường HTTPS công khai (cloudflared) chỉ cho webhook đi vào; trang quản trị
  // chỉ mở qua đó khi chủ chạy trên VPS và bật CHO_QUAN_TRI_HTTPS=1.
  const QUAN_TRI_HTTPS = process.env.CHO_QUAN_TRI_HTTPS === "1";
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });

  const FILE_CH = path.join(DATA, "cau-hinh.json");
  const config = new ConfigStore(FILE_CH, process.env);
  const layCauHinh = () => config.get();
  const ghiCauHinh = (them) => config.patch(them);
  // Máy tính cá nhân: chỉ nghe 127.0.0.1 — trang quản trị không ai ngoài máy này mở được.
  // VPS dùng tên miền riêng: cũng chỉ 127.0.0.1, từ ngoài vào phải qua HTTPS của tên miền.
  // VPS dùng đường hầm: 0.0.0.0 để chủ VPS mở từ xa (có mật khẩu).
  const hostCan = () => process.env.HOST || (config.get().tenMien ? "127.0.0.1" : "0.0.0.0");
  const HOST = hostCan();




  // Nhật ký nằm trong bảng nhat_ky; trước khi mở DB chỉ in ra console. Nhật ký hỏng không được làm hỏng bot.
  let nhatKy = null;
  const ghiNhatKy = (o) => { nhatKy?.ghi(o).catch(() => {}); };
  const bao = (kenh, loi) => { console.error(`[${kenh}] ${loi}`); ghiNhatKy({ kenh, loi }); };

  const db = await openKnowledgeBase(DATA);
  nhatKy = openJournal(db);
  const kho = new KnowledgeBase(db);
  await kho.importLegacyFolder(path.join(DATA, "tai-lieu"));
  const hopThu = new Inbox(db);
  await hopThu.don();
  setInterval(() => hopThu.don().catch(e => bao("hop-thu", e.message)), 86400e3).unref();
  const boNao = new ReplyEngine({ layCauHinh, ghiCauHinh, kho, hopThu, ghiNhatKy, ve: openTickets(db) });
  // Dữ liệu công ty chung với bảng quản lý: bot đọc Kho/Tài liệu, tin khách đổ về Hộp chat + CRM.
  const erp = new Erp(db, { kho, ghiNhatKy: (loai, chu) => ghiNhatKy({ kenh: "erp", vao: chu, loi: loai === "loi" ? chu : undefined }) });
  boNao.erp = erp;
  hopThu.sauGhi = async (kenh, ma, o) => await erp.ghiTin(kenh, ma, o);
  // Thư mục Google Drive trên máy: quét 5 phút một lần, tệp mới/sửa vào Tài liệu nội bộ.
  // Google Sheet đã nhập: kéo lại cùng vòng 5 phút, sửa trên Sheet thì app tự theo.
  setInterval(async () => {
    if (config.get().driveThuMuc) try { await erp.quetThuMuc(config.get().driveThuMuc); } catch { /* ổ Drive chưa mở */ }
    for (const sh of config.get().sheets || []) erp.nhapSheet(sh.link, sh.loai).then(() => { sh.loi = ""; }, (e) => { sh.loi = e.message; });
  }, 5 * 60e3).unref();
  // Nhân viên AI nhận việc được giao ở trang Công việc, quét 15 giây một lần.
  const nvAi = new AiStaff({ erp, layCauHinh, ghiNhatKy, bao: (...a) => bao(...a) });
  await nvAi.damBao();
  // Có việc mới/đổi người làm là AI nhận ngay, không chờ vòng quét; vòng 15 giây chỉ để nhặt việc còn sót sau khi khởi động lại.
  { const ghi = erp.ghiNhieu.bind(erp); erp.ghiNhieu = async (doi, nguon) => { const kq = await ghi(doi, nguon); if (doi.some((d) => d.kho === "congViec")) setImmediate(() => nvAi.vong().catch(e => bao("ai", e.message))); return kq; }; }
  await nvAi.vong();
  setInterval(() => nvAi.vong().catch(e => bao("ai", e.message)), 15e3).unref();
  if (process.env.TU_VAN_HANH === "1") await new OpsAdvisor({ erp, bao: (...a) => bao(...a) }).chay();
  // Bảng quản lý chạy ở cổng khác trên máy này → cho phép gọi /api có kèm phiên.
  const NGUON_BANG = new Set((process.env.KENH_BANG || "http://localhost:3011,http://127.0.0.1:3011,http://localhost:5173").split(",").map((s) => s.trim()));
  // Bảng do chính máy này phát ở /bang/ cũng là nguồn tin cậy.
  // Bản quyền: key phải còn dùng được thì mới mở bảng. Mỗi máy hỏi cổng 12 giờ một lần (nhẹ cho VPS);
  // chỉ khoá khi cổng trả 401/403 hai lượt liền, mạng lỗi thì vẫn cho dùng tiếp.
  const BAN_QUYEN = { hong: 0, luc: 0 };
  async function kiemBanQuyen() {
    if (!config.get().khoa) return;
    BAN_QUYEN.luc = Date.now();
    try {
      const r = await fetch("https://revidapi.com/v1/account", { headers: { Authorization: "Bearer " + config.get().khoa }, signal: AbortSignal.timeout(15e3) });
      BAN_QUYEN.hong = r.status === 401 || r.status === 403 ? BAN_QUYEN.hong + 1 : r.ok ? 0 : BAN_QUYEN.hong;
    } catch { /* mất mạng: giữ nguyên */ }
  }
  setTimeout(kiemBanQuyen, 10e3).unref();
  setInterval(kiemBanQuyen, 12 * 3600e3).unref();
  if (process.env.KENH_BANG_DIR) for (const h of ["127.0.0.1", "localhost"]) NGUON_BANG.add(`http://${h}:${CONG}`);
  // Nhiều Zalo cá nhân chung một hộp thư: zalo (tài khoản 1, giữ tên tệp cũ), zalo2, zalo3.
  // Ô chưa quét QR không có tệp phiên nên không chạy gì.
  const ZALO_TK = ["zalo", "zalo2", "zalo3"];
  const channels = new ChannelRegistry();
  const channelDeps = { replyEngine: boNao, inbox: hopThu, getConfig: layCauHinh, patchConfig: ghiCauHinh, reportError: bao };
  const ZALO = Object.fromEntries(ZALO_TK.map((k) => [k, channels.register(new ZaloPersonal({ ...channelDeps, id: k, fileDangNhap: path.join(DATA, k + "-phien.json") }))]));
  const zalo = ZALO.zalo;
  const zaloOA = channels.register(new ZaloOA(channelDeps));
  const guiGanDay = new Map();   // "khoa\nchu" → lúc gửi tay, chặn gửi trùng
  const fanpage = channels.register(new FacebookPage(channelDeps));
  const telegram = channels.register(new Telegram(channelDeps));
  const web = channels.register(new WebChat(channelDeps));
  boNao.guiQua = async (kenh, ma, chu, loai) => channels.require(kenh).send(ma, chu, loai);
  scheduleOwnerReport({ erp, layCauHinh, guiQua: boNao.guiQua, bao, daNhacKho: openReminded(db) });
  // Kênh đăng qua trình duyệt (FB cá nhân, TikTok, YouTube): ghi trạng thái đăng nhập vào cấu hình khi cookie đổi.
  const TD = createBrowserPool({ thuMuc: path.join(DATA, "trinh-duyet"), bao, khiDoi: (id, dn) => {
    const d = layCauHinh().dangBai || {};
    ghiCauHinh({ dangBai: { ...d, trinhDuyet: (d.trinhDuyet || []).map((t) => t.id === id ? { ...t, dn } : t) } });
  } });
  schedulePosts({ erp, layCauHinh, ghiCauHinh, bao, dsKenh: () => dsKenhDang(), td: TD });
  const NHIP_WEB = new Map();   // ip → số tin trong phút này
  // Chia cuộc mới cho nhân viên ít việc nhất (24 giờ qua). Tắt chia tự động thì cuộc nằm ở "Chưa giao".
  // Từ khoá so không dấu, không phân biệt hoa thường: "si" khớp "sỉ", "SỈ".
  hopThu.theTuDong = (chu) => {
    const c = " " + foldText(chu).replace(/[^a-z0-9]+/g, " ") + " ";
    return (config.get().the || []).filter((t) => (t.tu || "").split(",").map((x) => foldText(x).replace(/[^a-z0-9]+/g, " ").trim()).filter(Boolean)
      .some((x) => c.includes(" " + x + " "))).map((t) => t.id);
  };
  hopThu.chonNguoi = (tai) => {
    const ds = config.get().chiaTuDong ? (config.get().nhanVien || []) : [];
    return ds.length ? ds.reduce((a, b) => ((tai[b.id] || 0) < (tai[a.id] || 0) ? b : a)).id : null;
  };
  channels.startAll();


  // Phiên đăng nhập + chặn dò mật khẩu (module http/auth).
  const sessions = new SessionStore(path.join(DATA, ".phien.json"));
  const throttle = new LoginThrottle();
  const DIST = import.meta.dirname;

  // Địa chỉ nhân viên mở được trang Hộp thư: mạng nội bộ (khi bot nghe 0.0.0.0) và tên miền riêng.
  function diaChiNhanVien() {
    const ds = [];
    if (config.get().tenMien && QUAN_TRI_HTTPS) ds.push(`https://${config.get().tenMien}`);
    if (HOST === "0.0.0.0") for (const ip of Object.values(os.networkInterfaces()).flat())
      if (ip && ip.family === "IPv4" && !ip.internal) ds.push(`http://${ip.address}:${CONG}`);
    return ds;
  }

  // Cấu hình gửi ra trang quản trị: che khoá/token, chỉ hiện 4 ký tự cuối.
  function dsKenhDang() {
    const c = layCauHinh(), pr = c.dangBai?.prompt || {};
    return [
      ...(c.facebook?.trang || []).map((t) => ({ ma: "fb:" + t.id, ten: t.ten || "Fanpage " + t.id, loai: "facebook" })),
      ...(c.facebook?.trang || []).filter((t) => t.ig).map((t) => ({ ma: "ig:" + t.ig, ten: "@" + (t.igTen || t.ig), loai: "instagram" })),
      ...(c.dangBai?.threads || []).map((t) => ({ ma: "th:" + t.id, ten: "@" + t.ten, loai: "threads", het: t.het })),
      ...(c.dangBai?.telegram || []).map((t) => ({ ma: "tg:" + t.id, ten: t.ten, loai: "telegram" })),
      ...(c.dangBai?.wordpress || []).map((t) => ({ ma: "wp:" + t.id, ten: t.ten, loai: "wordpress" })),
      ...(c.dangBai?.trinhDuyet || []).map((t) => ({ ma: "td:" + t.id, ten: t.ten, loai: t.loai, dn: !!t.dn })),
    ].map((k) => ({ ...k, prompt: pr[k.ma] || "" }));
  }
  // Xác thực domain của Zalo: Zalo không nhận webhook ở domain chưa xác thực. Khách dán
  // thẻ meta (hoặc chỉ mã) / tệp HTML Zalo đưa; ta trả lại đúng chỗ Zalo sẽ đọc.
  function metaXacThucZalo() {
    const s = String(config.get().zaloOA?.xacThucNoiDung || "").trim();
    if (/^[A-Za-z0-9_-]{8,200}$/.test(s)) return `<meta name="zalo-platform-site-verification" content="${s}" />`;
    const m = /<meta\s+[^<>]*zalo-platform-site-verification[^<>]*>/i.exec(s);
    const ma = m && /content\s*=\s*["']([A-Za-z0-9_-]{8,200})["']/i.exec(m[0]);
    return ma ? `<meta name="zalo-platform-site-verification" content="${ma[1]}" />` : "";
  }
  function tepXacThucZalo(p) {
    const ten = String(config.get().zaloOA?.xacThucTen || "").trim().replace(/^\/+/, "");
    if (!ten || !/^[A-Za-z0-9_.-]{1,100}\.html?$/.test(ten) || p !== "/" + ten) return null;
    const s = String(config.get().zaloOA?.xacThucNoiDung || "").trim();
    return s.includes("<") ? s : `<!doctype html><html><head>${metaXacThucZalo()}</head><body></body></html>`;
  }

  async function docTepGiaoDien(tep, res, cors = {}) {
    try {
      return await fs.promises.readFile(tep, "utf8");
    } catch (e) {
      if (!["ENOENT", "ENOTDIR"].includes(e.code)) throw e;
      res.writeHead(503, { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ loi: "Thiếu tệp giao diện Kênh Chat." }));
      return null;
    }
  }


  // Đường HTTPS cho webhook: tên miền riêng (CustomDomainSetup) hoặc đường hầm Cloudflare miễn phí (tunnel/).
  const tunnel = createTunnelState(config.get().tenMien);
  process.on("exit", () => tunnel.proc?.kill());
  if (!process.env.REVID_GOP) for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(0));
  startQuickTunnel({ state: tunnel, config, dataDir: DATA, appDir: GOC, port: CONG });
  const domainSetup = new CustomDomainSetup({ config, state: tunnel, appDir: GOC, dataDir: DATA, port: CONG, currentHost: HOST, wantedHost: hostCan });

  return { GOC, DATA, CONG, QUAN_TRI_HTTPS, config, layCauHinh, ghiCauHinh, HOST, nhatKy, ghiNhatKy, bao, db, kho, hopThu, boNao, erp, nvAi, NGUON_BANG, BAN_QUYEN, kiemBanQuyen, ZALO_TK, channels, channelDeps, ZALO, zalo, zaloOA, guiGanDay, fanpage, telegram, web, TD, NHIP_WEB, diaChiNhanVien, dsKenhDang, metaXacThucZalo, tepXacThucZalo, docTepGiaoDien, sessions, throttle, DIST, FILE_CH, hostCan, tunnel, domainSetup };
}

export type AppServices = Awaited<ReturnType<typeof bootstrap>>;
