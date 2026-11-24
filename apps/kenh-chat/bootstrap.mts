import { http } from "./lib/http.mjs";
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

  const APP_DIR = path.resolve(import.meta.dirname, "..");
  const DATA = process.env.KENH_DATA || path.join(APP_DIR, "data");
  const PORT = Number(process.env.CONG || 8790);
  // Qua đường HTTPS công khai (cloudflared) chỉ cho webhook đi vào; trang quản trị
  // chỉ mở qua đó khi chủ chạy trên VPS và bật CHO_QUAN_TRI_HTTPS=1.
  const ADMIN_OVER_HTTPS = process.env.CHO_QUAN_TRI_HTTPS === "1";
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });

  const CONFIG_FILE = path.join(DATA, "cau-hinh.json");
  const config = new ConfigStore(CONFIG_FILE, process.env);
  const getConfig = () => config.get();
  const patchConfig = (extra) => config.patch(extra);
  // Máy tính cá nhân: chỉ nghe 127.0.0.1 — trang quản trị không ai ngoài máy này mở được.
  // VPS dùng tên miền riêng: cũng chỉ 127.0.0.1, từ ngoài vào phải qua HTTPS của tên miền.
  // VPS dùng đường hầm: 0.0.0.0 để chủ VPS mở từ xa (có mật khẩu).
  const wantedHost = () => process.env.HOST || (config.get().customDomain ? "127.0.0.1" : "0.0.0.0");
  const HOST = wantedHost();

  // Nhật ký nằm trong bảng nhat_ky; trước khi mở DB chỉ in ra console. Nhật ký hỏng không được làm hỏng bot.
  let journal = null;
  const logEvent = (o) => { journal?.write(o).catch(() => {}); };
  const reportError = (channel, error) => { console.error(`[${channel}] ${error}`); logEvent({ kenh: channel, loi: error }); };

  const db = await openKnowledgeBase(DATA);
  journal = openJournal(db);
  const knowledgeBase = new KnowledgeBase(db);
  await knowledgeBase.importLegacyFolder(path.join(DATA, "tai-lieu"));
  const inbox = new Inbox(db);
  await inbox.pruneOld();
  setInterval(() => inbox.pruneOld().catch(e => reportError("hop-thu", e.message)), 86400e3).unref();
  const replyEngine = new ReplyEngine({ getConfig, patchConfig, knowledgeBase, inbox, logEvent, tickets: openTickets(db) });
  // Dữ liệu công ty chung với bảng quản lý: bot đọc Kho/Tài liệu, tin khách đổ về Hộp chat + CRM.
  const erp = new Erp(db, { knowledgeBase, log: (kind, text) => logEvent({ kenh: "erp", vao: text, loi: kind === "loi" ? text : undefined }) });
  replyEngine.erp = erp;
  inbox.afterRecord = async (channel, contactId, o) => await erp.recordChatMessage(channel, contactId, o);
  // Thư mục Google Drive trên máy: quét 5 phút một lần, tệp mới/sửa vào Tài liệu nội bộ.
  // Google Sheet đã nhập: kéo lại cùng vòng 5 phút, sửa trên Sheet thì app tự theo.
  setInterval(async () => {
    if (config.get().driveFolder) try { await erp.scanFolder(config.get().driveFolder); } catch { /* ổ Drive chưa mở */ }
    for (const sh of config.get().sheets || []) erp.importSheet(sh.link, sh.loai).then(() => { sh.loi = ""; }, (e) => { sh.loi = e.message; });
  }, 5 * 60e3).unref();
  // Nhân viên AI nhận việc được giao ở trang Công việc, quét 15 giây một lần.
  const aiStaff = new AiStaff({ erp, getConfig, logEvent, reportError });
  await aiStaff.ensureStaffRecords();
  // Có việc mới/đổi người làm là AI nhận ngay, không chờ vòng quét; vòng 15 giây chỉ để nhặt việc còn sót sau khi khởi động lại.
  { const writeMany = erp.writeMany.bind(erp); erp.writeMany = async (changes, source) => { const result = await writeMany(changes, source); if (changes.some((d) => d.kho === "congViec")) setImmediate(() => aiStaff.runRound().catch(e => reportError("ai", e.message))); return result; }; }
  await aiStaff.runRound();
  setInterval(() => aiStaff.runRound().catch(e => reportError("ai", e.message)), 15e3).unref();
  if (process.env.TU_VAN_HANH === "1") await new OpsAdvisor({ erp, reportError }).run();
  // Bảng quản lý chạy ở cổng khác trên máy này → cho phép gọi /api có kèm phiên.
  const DASHBOARD_ORIGINS = new Set((process.env.KENH_BANG || "http://localhost:3011,http://127.0.0.1:3011,http://localhost:5173").split(",").map((s) => s.trim()));
  // Bảng do chính máy này phát ở /bang/ cũng là nguồn tin cậy.
  // Bản quyền: key phải còn dùng được thì mới mở bảng. Mỗi máy hỏi cổng 12 giờ một lần (nhẹ cho VPS);
  // chỉ khoá khi cổng trả 401/403 hai lượt liền, mạng lỗi thì vẫn cho dùng tiếp.
  const LICENSE_STATE = { hong: 0, luc: 0 };
  async function checkLicense() {
    if (!config.get().apiKey) return;
    LICENSE_STATE.luc = Date.now();
    try {
      const r = await http.get("https://revidapi.com/v1/account", { headers: { Authorization: "Bearer " + config.get().apiKey }, timeout: 15e3 });
      LICENSE_STATE.hong = r.status === 401 || r.status === 403 ? LICENSE_STATE.hong + 1 : r.status < 400 ? 0 : LICENSE_STATE.hong;
    } catch { /* mất mạng: giữ nguyên */ }
  }
  setTimeout(checkLicense, 10e3).unref();
  setInterval(checkLicense, 12 * 3600e3).unref();
  if (process.env.KENH_BANG_DIR) for (const h of ["127.0.0.1", "localhost"]) DASHBOARD_ORIGINS.add(`http://${h}:${PORT}`);
  // Nhiều Zalo cá nhân chung một hộp thư: zalo (tài khoản 1, giữ tên tệp cũ), zalo2, zalo3.
  // Ô chưa quét QR không có tệp phiên nên không chạy gì.
  const ZALO_ACCOUNT_IDS = ["zalo", "zalo2", "zalo3"];
  const channels = new ChannelRegistry();
  const channelDeps = { replyEngine: replyEngine, inbox: inbox, getConfig: getConfig, patchConfig: patchConfig, reportError: reportError };
  const zaloAccounts = Object.fromEntries(ZALO_ACCOUNT_IDS.map((k) => [k, channels.register(new ZaloPersonal({ ...channelDeps, id: k, sessionFile: path.join(DATA, k + "-phien.json") }))]));
  const zaloPersonal = zaloAccounts.zalo;
  const zaloOA = channels.register(new ZaloOA(channelDeps));
  const recentSends = new Map();   // "khoa\nchu" → lúc gửi tay, chặn gửi trùng
  const facebookPage = channels.register(new FacebookPage(channelDeps));
  const telegram = channels.register(new Telegram(channelDeps));
  const webChat = channels.register(new WebChat(channelDeps));
  replyEngine.sendVia = async (channel, contactId, text, kind) => channels.require(channel).send(contactId, text, kind);
  scheduleOwnerReport({ erp, getConfig, sendVia: replyEngine.sendVia, reportError, remindedStore: openReminded(db) });
  // Kênh đăng qua trình duyệt (FB cá nhân, TikTok, YouTube): ghi trạng thái đăng nhập vào cấu hình khi cookie đổi.
  const browserPool = createBrowserPool({ folder: path.join(DATA, "trinh-duyet"), reportError, onLoginChange: (id, dn) => {
    const d = getConfig().dangBai || {};
    patchConfig({ dangBai: { ...d, trinhDuyet: (d.trinhDuyet || []).map((t) => t.id === id ? { ...t, dn } : t) } });
  } });
  schedulePosts({ erp, getConfig, patchConfig, reportError, listChannels: () => listPostChannels(), browserPool });
  const WEB_RATE = new Map();   // ip → số tin trong phút này
  // Chia cuộc mới cho nhân viên ít việc nhất (24 giờ qua). Tắt chia tự động thì cuộc nằm ở "Chưa giao".
  // Từ khoá so không dấu, không phân biệt hoa thường: "si" khớp "sỉ", "SỈ".
  inbox.autoTags = (text) => {
    const c = " " + foldText(text).replace(/[^a-z0-9]+/g, " ") + " ";
    return (config.get().tags || []).filter((t) => (t.keywords || "").split(",").map((x) => foldText(x).replace(/[^a-z0-9]+/g, " ").trim()).filter(Boolean)
      .some((x) => c.includes(" " + x + " "))).map((t) => t.id);
  };
  inbox.pickAssignee = (tai) => {
    const list = config.get().autoAssign ? (config.get().staff || []) : [];
    return list.length ? list.reduce((a, b) => ((tai[b.id] || 0) < (tai[a.id] || 0) ? b : a)).id : null;
  };
  channels.startAll();


  // Phiên đăng nhập + chặn dò mật khẩu (module http/auth).
  const sessions = new SessionStore(path.join(DATA, ".phien.json"));
  const throttle = new LoginThrottle();
  const DIST_DIR = import.meta.dirname;

  // Địa chỉ nhân viên mở được trang Hộp thư: mạng nội bộ (khi bot nghe 0.0.0.0) và tên miền riêng.
  function staffUrls() {
    const list = [];
    if (config.get().customDomain && ADMIN_OVER_HTTPS) list.push(`https://${config.get().customDomain}`);
    if (HOST === "0.0.0.0") for (const ip of Object.values(os.networkInterfaces()).flat())
      if (ip && ip.family === "IPv4" && !ip.internal) list.push(`http://${ip.address}:${PORT}`);
    return list;
  }

  // Cấu hình gửi ra trang quản trị: che khoá/token, chỉ hiện 4 ký tự cuối.
  function listPostChannels() {
    const c = getConfig(), pr = c.dangBai?.prompt || {};
    return [
      ...(c.facebook?.pages || []).map((t) => ({ ma: "fb:" + t.id, ten: t.name || "Fanpage " + t.id, loai: "facebook" })),
      ...(c.facebook?.pages || []).filter((t) => t.ig).map((t) => ({ ma: "ig:" + t.ig, ten: "@" + (t.igTen || t.ig), loai: "instagram" })),
      ...(c.dangBai?.threads || []).map((t) => ({ ma: "th:" + t.id, ten: "@" + t.ten, loai: "threads", het: t.het })),
      ...(c.dangBai?.telegram || []).map((t) => ({ ma: "tg:" + t.id, ten: t.ten, loai: "telegram" })),
      ...(c.dangBai?.wordpress || []).map((t) => ({ ma: "wp:" + t.id, ten: t.ten, loai: "wordpress" })),
      ...(c.dangBai?.trinhDuyet || []).map((t) => ({ ma: "td:" + t.id, ten: t.ten, loai: t.loai, dn: !!t.dn })),
    ].map((k) => ({ ...k, prompt: pr[k.ma] || "" }));
  }
  // Xác thực domain của Zalo: Zalo không nhận webhook ở domain chưa xác thực. Khách dán
  // thẻ meta (hoặc chỉ mã) / tệp HTML Zalo đưa; ta trả lại đúng chỗ Zalo sẽ đọc.
  function zaloVerifyMeta() {
    const s = String(config.get().zaloOA?.verifyContent || "").trim();
    if (/^[A-Za-z0-9_-]{8,200}$/.test(s)) return `<meta name="zalo-platform-site-verification" content="${s}" />`;
    const m = /<meta\s+[^<>]*zalo-platform-site-verification[^<>]*>/i.exec(s);
    const ma = m && /content\s*=\s*["']([A-Za-z0-9_-]{8,200})["']/i.exec(m[0]);
    return ma ? `<meta name="zalo-platform-site-verification" content="${ma[1]}" />` : "";
  }
  function zaloVerifyFile(p) {
    const name = String(config.get().zaloOA?.verifyFileName || "").trim().replace(/^\/+/, "");
    if (!name || !/^[A-Za-z0-9_.-]{1,100}\.html?$/.test(name) || p !== "/" + name) return null;
    const s = String(config.get().zaloOA?.verifyContent || "").trim();
    return s.includes("<") ? s : `<!doctype html><html><head>${zaloVerifyMeta()}</head><body></body></html>`;
  }

  async function readUiFile(file, res, cors = {}) {
    try {
      return await fs.promises.readFile(file, "utf8");
    } catch (e) {
      if (!["ENOENT", "ENOTDIR"].includes(e.code)) throw e;
      res.writeHead(503, { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ loi: "Thiếu tệp giao diện Kênh Chat." }));
      return null;
    }
  }


  // Đường HTTPS cho webhook: tên miền riêng (CustomDomainSetup) hoặc đường hầm Cloudflare miễn phí (tunnel/).
  const tunnel = createTunnelState(config.get().customDomain);
  process.on("exit", () => tunnel.proc?.kill());
  if (!process.env.REVID_GOP) for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(0));
  startQuickTunnel({ state: tunnel, config, dataDir: DATA, appDir: APP_DIR, port: PORT });
  const domainSetup = new CustomDomainSetup({ config, state: tunnel, appDir: APP_DIR, dataDir: DATA, port: PORT, currentHost: HOST, wantedHost: wantedHost });

  return { APP_DIR, DATA, PORT, ADMIN_OVER_HTTPS, config, getConfig, patchConfig, HOST, journal, logEvent, reportError, db, knowledgeBase, inbox, replyEngine, erp, aiStaff, DASHBOARD_ORIGINS, LICENSE_STATE, checkLicense, ZALO_ACCOUNT_IDS, channels, channelDeps, zaloAccounts, zaloPersonal, zaloOA, recentSends, facebookPage, telegram, webChat, browserPool, WEB_RATE, staffUrls, listPostChannels, zaloVerifyMeta, zaloVerifyFile, readUiFile, sessions, throttle, DIST_DIR, CONFIG_FILE, wantedHost, tunnel, domainSetup };
}

export type AppServices = Awaited<ReturnType<typeof bootstrap>>;
