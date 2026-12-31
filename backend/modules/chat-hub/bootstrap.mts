import { asError } from "../../infrastructure/errors.js";
import { http } from "./lib/http.mjs";
import fs from "node:fs";
import path from "node:path";
import { KnowledgeBase, openKnowledgeBase } from "./domain/knowledge-base.mjs";
import { ragFromEnv } from "./domain/hybrid-search.mjs";
import { foldText } from "./lib/text.mjs";
import { Inbox } from "./domain/inbox.mjs";
import { runDrip } from "./domain/drip.mjs";
import { openJournal } from "./domain/journal.mjs";
import { openIncoming } from "./domain/incoming.mjs";
import { openTickets } from "./domain/tickets.mjs";
import { openReminded } from "./domain/reminded.mjs";
import { createWooCatchUp, WOO_CATCH_UP_MS } from "./domain/woo-catch-up.mjs";
import { Erp } from "./domain/erp.mjs";
import { ReplyEngine } from "./domain/reply-engine.mjs";
import { AiStaff } from "./domain/ai-staff.mjs";
import { scheduleOwnerReport } from "./domain/owner-report.mjs";
import { OpsAdvisor } from "./domain/ops-advisor.mjs";
import { schedulePosts } from "./domain/post-scheduler.mjs";
import { createPostChannels } from "./domain/post-channels.mjs";
import { createBrowserPool } from "./lib/browser.mjs";
import { chatPersonaOwner } from "./domain/reply-preview.mjs";
import { registerPromptOwner } from "../../infrastructure/ai-trace/index.js";
import { migrateBusinessProfile, bindBusinessProfile, unbindBusinessProfile, bindKnowledge, bindZaloPersonal, bindKnowledgeGaps, bindPublicOrigin, bindTourPrices } from "./public-api.mjs";
import { getDb } from "../../infrastructure/store.js";
import { ConfigStore } from "./config.mjs";
import { ChannelRegistry } from "./channels/registry.mjs";
import { ZaloPersonal } from "./channels/zalo-personal.mjs";
import { ZaloOA } from "./channels/zalo-oa.mjs";
import { FacebookPage } from "./channels/facebook-page.mjs";
import { Telegram } from "./channels/telegram.mjs";
import { WebChat } from "./channels/web-chat.mjs";
import { BACKEND_DIR, FRONTEND_BUILD } from "../../infrastructure/store.js";
import { createTunnelState, startQuickTunnel, stopQuickTunnel } from "./tunnel/cloudflared.mjs";
import { PORT } from "../../infrastructure/runtime.js";

// Dựng và nối mọi service của Kênh Chat; thứ tự khởi tạo giữ y như bản server.mts cũ; chat-hub.module.mts gọi hàm này khi AppLifecycle.startAll().
export async function bootstrap() {

  const APP_DIR = path.join(BACKEND_DIR, "modules", "chat-hub");
  const DATA = process.env.CHAT_HUB_DATA || path.join(APP_DIR, "data");
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });

  const CONFIG_FILE = path.join(DATA, "config.json");
  const config = new ConfigStore(CONFIG_FILE, process.env);
  migrateBusinessProfile(config, getDb().brain?.business);
  const getConfig = () => config.get();
  const patchConfig = (extra: Record<string, any>) => config.patch(extra);

  // Nhật ký nằm trong bảng nhat_ky; trước khi mở DB chỉ in ra console. Nhật ký hỏng không được làm hỏng bot.
  let journal: ReturnType<typeof openJournal> | null = null;
  const logEvent = (o: Record<string, any>) => { journal?.write(o).catch(() => {}); };
  const reportError = (channel: string, error: string) => { console.error(`[${channel}] ${error}`); logEvent({ channel: channel, error: error }); };

  const db = await openKnowledgeBase(DATA);
  journal = openJournal(db);
  const knowledgeBase = new KnowledgeBase(db);
  if (getConfig().ragIndexVersion < 3) {
    try { await knowledgeBase.reindex(); patchConfig({ ragIndexVersion: 3 }); }
    catch (e) { reportError("document", "Lập lại chỉ mục tài liệu lỗi, lần khởi động sau thử lại: " + asError(e).message); }
  }
  await knowledgeBase.loadPriceList();
  // Nạp model chạy nền; chưa xong thì tìm bằng FTS.
  knowledgeBase.rag = ragFromEnv(db);
  void knowledgeBase.rag?.start().catch(e => reportError("document", asError(e).message));
  const inbox = new Inbox(db);
  await inbox.pruneOld();
  setInterval(() => inbox.pruneOld().catch(e => reportError("hop-thu", e.message)), 86400e3).unref();
  const replyEngine = new ReplyEngine({ getConfig, patchConfig, knowledgeBase, inbox, logEvent, tickets: openTickets(db) });
  // Dữ liệu công ty chung với bảng quản lý: bot đọc Kho/Tài liệu, tin khách đổ về Hộp chat + CRM.
  const erp = new Erp(db, { knowledgeBase, log: (kind, text) => logEvent({ channel: "erp", input: text, error: kind === "error" ? text : undefined }) });
  await erp.pruneKnowledge().catch(e => reportError("document", asError(e).message));
  replyEngine.erp = erp;
  const isPaused = () => !!getDb().settings.automationPaused;
  replyEngine.isPaused = isPaused;
  inbox.afterRecord = async (channel, contactId, o) => await erp.recordChatMessage(channel, contactId, o);
  inbox.onCrmError = (e) => reportError("crm", "Chưa chép được tin sang CRM, sẽ thử lại: " + e.message);
  const retryCrm = () => inbox.retryCrm().catch((e) => reportError("crm", e.message));
  void retryCrm();
  setInterval(retryCrm, 5 * 60e3).unref();
  // Đơn website bị lỡ lúc máy tắt: kéo bù khi mở app rồi mỗi 15 phút (chỉ khi đã nhập khoá REST).
  const catchUpWoo = createWooCatchUp({ db, erp, getConfig, reportError });
  void catchUpWoo();
  setInterval(() => void catchUpWoo(), WOO_CATCH_UP_MS).unref();
  // Thư mục Google Drive trên máy: quét 5 phút một lần, tệp mới/sửa vào Tài liệu nội bộ.
  // Google Sheet đã nhập: kéo lại ngay khi mở app rồi mỗi 5 phút, sửa trên Sheet thì app tự theo.
  // Lỗi đã được lưu theo Sheet (sheet_sync) để hiện ở thẻ Google Sheet và màn Cảnh báo.
  let syncing = false;   // vòng trước còn chạy (Sheet lớn, mạng chậm) thì bỏ nhịp này
  const syncSources = async (scanDrive: boolean) => {
    if (syncing) return;
    syncing = true;
    try {
      const folder = config.get().driveFolder; if (scanDrive && folder) try { await erp.scanFolder(folder); } catch { /* ổ Drive chưa mở */ }
      for (const sh of config.get().sheets || []) await erp.importSheet(sh.link, sh.kind).catch(() => {});
    } finally { syncing = false; }
  };
  void syncSources(false);
  setInterval(() => void syncSources(true), 5 * 60e3).unref();
  // Nhân viên AI nhận việc được giao ở trang Công việc, quét 15 giây một lần.
  const aiStaff = new AiStaff({ erp, getConfig, logEvent, reportError, isPaused });
  await aiStaff.ensureStaffRecords();
  // Có việc mới/đổi người làm là AI nhận ngay, không chờ vòng quét; vòng 15 giây chỉ để nhặt việc còn sót sau khi khởi động lại.
  { const writeMany = erp.writeMany.bind(erp); erp.writeMany = async (changes, source) => { const result = await writeMany(changes, source); if (changes.some((d) => d.store === "tasks")) setImmediate(() => aiStaff.runRound().catch(e => reportError("ai", e.message))); return result; }; }
  await aiStaff.runRound();
  setInterval(() => aiStaff.runRound().catch(e => reportError("ai", e.message)), 15e3).unref();
  if (process.env.AUTO_OPERATIONS === "1") await new OpsAdvisor({ erp, reportError, getConfig }).run();
  // Bảng quản lý chạy ở cổng khác trên máy này → cho phép gọi /api có kèm phiên.
  const DASHBOARD_ORIGINS = new Set((process.env.ERP_DASHBOARD_URL || "http://localhost:3011,http://127.0.0.1:3011,http://localhost:5173").split(",").map((s) => s.trim()));
  // Bảng do chính máy này phát ở /board/ cũng là nguồn tin cậy.
  // Bản quyền: key phải còn dùng được thì mới mở bảng. Mỗi máy hỏi cổng 12 giờ một lần (nhẹ cho VPS);
  // chỉ khoá khi cổng trả 401/403 hai lượt liền, mạng lỗi thì vẫn cho dùng tiếp.
  const LICENSE_STATE = { failed: 0, timestamp: 0 };
  async function checkLicense() {
    if (!process.env.ERP_DASHBOARD_DIR || !config.get().apiKey) return;   // chỉ bảng /board cần bản quyền
    LICENSE_STATE.timestamp = Date.now();
    try {
      const r = await http.get("https://revidapi.com/v1/account", { headers: { Authorization: "Bearer " + config.get().apiKey }, timeout: 15e3 });
      LICENSE_STATE.failed = r.status === 401 || r.status === 403 ? LICENSE_STATE.failed + 1 : r.status < 400 ? 0 : LICENSE_STATE.failed;
    } catch { /* mất mạng: giữ nguyên */ }
  }
  setTimeout(checkLicense, 10e3).unref();
  setInterval(checkLicense, 12 * 3600e3).unref();
  if (process.env.ERP_DASHBOARD_DIR) for (const h of ["127.0.0.1", "localhost"]) DASHBOARD_ORIGINS.add(`http://${h}:${PORT}`);
  // Nhiều Zalo cá nhân chung một hộp thư: zalo (tài khoản 1, giữ tên tệp cũ), zalo2, zalo3.
  // Ô chưa quét QR không có tệp phiên nên không chạy gì.
  const ZALO_ACCOUNT_IDS = ["zalo", "zalo2", "zalo3"];
  const channels = new ChannelRegistry();
  const incoming = openIncoming(db);
  const channelDeps = { replyEngine: replyEngine, inbox: inbox, getConfig: getConfig, patchConfig: patchConfig, reportError: reportError, incoming };
  const zaloAccounts = Object.fromEntries(ZALO_ACCOUNT_IDS.map((k) => [k, channels.register(new ZaloPersonal({ ...channelDeps, id: k, sessionFile: path.join(DATA, k + "-session.json") }))]));
  const zaloPersonal = zaloAccounts.zalo;
  const zaloOA = channels.register(new ZaloOA(channelDeps));
  const recentSends = new Map();   // "khoa\nchu" → lúc gửi tay, chặn gửi trùng
  const facebookPage = channels.register(new FacebookPage(channelDeps));
  const telegram = channels.register(new Telegram(channelDeps));
  const webChat = channels.register(new WebChat(channelDeps));
  replyEngine.sendVia = channels.sender(reportError);
  scheduleOwnerReport({ erp, getConfig, sendVia: replyEngine.sendVia, reportError, remindedStore: openReminded(db) });
  // Kênh đăng qua trình duyệt (FB cá nhân, TikTok, YouTube): ghi trạng thái đăng nhập vào cấu hình khi cookie đổi.
  const browserPool = createBrowserPool({ folder: path.join(DATA, "browser"), reportError, onLoginChange: (id: string, loggedIn) => {
    const d = getConfig().publishing || {};
    patchConfig({ publishing: { ...d, browser: (d.browser || []).map((t: { id: string }) => t.id === id ? { ...t, loggedIn } : t) } });
  } });
  const postChannels = createPostChannels({ getConfig, patchConfig, browserPool });
  const listPostChannels = () => postChannels.list();
  const postScheduler = schedulePosts({ erp, getConfig, patchConfig, reportError, listChannels: listPostChannels, browserPool, postChannels, isPaused });
  const WEB_RATE = new Map();   // ip → số tin trong phút này
  // Chia cuộc mới cho nhân viên ít việc nhất (24 giờ qua). Tắt chia tự động thì cuộc nằm ở "Chưa giao".
  // Từ khoá so không dấu, không phân biệt hoa thường: "si" khớp "sỉ", "SỈ".
  inbox.autoTags = (text) => {
    const c = " " + foldText(text).replace(/[^a-z0-9]+/g, " ") + " ";
    return (config.get().tags || []).filter((t: { keywords?: string }) => (t.keywords || "").split(",").map((x: string) => foldText(x).replace(/[^a-z0-9]+/g, " ").trim()).filter(Boolean)
      .some((x: string) => c.includes(" " + x + " "))).map((t: {id: string}) => t.id);
  };
  inbox.pickAssignee = (workload) => {
    const list = config.get().autoAssign ? (config.get().staff || []) : [];
    return list.length ? list.reduce((a: { id: string }, b: { id: string }) => ((workload[b.id] || 0) < (workload[a.id] || 0) ? b : a)).id : null;
  };
  // Trước khi kênh nhận tin mới: cuộc nào đang chờ trả lời từ lần chạy trước thì báo cho nhân viên.
  if (getConfig().enabled) await inbox.flagUnanswered(getConfig().ignoreList).catch((e) => reportError("hop-thu", e.message));
  const replayIncoming = await incoming.pending((e) => reportError("tin-cho", e.message));   // đọc trước khi kênh nhận tin mới
  channels.startAll();
  void replayIncoming();
  let dripBusy = false;
  setInterval(() => {
    if (dripBusy) return;
    dripBusy = true;
    runDrip({ db, inbox, channels, getConfig, isPaused }).catch((e) => reportError("drip", e.message)).finally(() => { dripBusy = false; });
  }, 5 * 60e3).unref();


  const DIST_DIR = import.meta.dirname;

  // Xác thực domain của Zalo: Zalo không nhận webhook ở domain chưa xác thực. Khách dán
  // tệp HTML Zalo đưa (hoặc thẻ meta/mã, được gói vào tệp đó); ta phục vụ đúng tên tệp.
  // Trang chủ "/" không mở ra Internet nên cách xác thực bằng thẻ meta không dùng được.
  function zaloVerifyMeta() {
    const s = String(config.get().zaloOA?.verifyContent || "").trim();
    if (/^[A-Za-z0-9_-]{8,200}$/.test(s)) return `<meta name="zalo-platform-site-verification" content="${s}" />`;
    const m = /<meta\s+[^<>]*zalo-platform-site-verification[^<>]*>/i.exec(s);
    const verificationMatch = m && /content\s*=\s*["']([A-Za-z0-9_-]{8,200})["']/i.exec(m[0]);
    return verificationMatch ? `<meta name="zalo-platform-site-verification" content="${verificationMatch[1]}" />` : "";
  }
  function zaloVerifyFile(p: string) {
    const name = String(config.get().zaloOA?.verifyFileName || "").trim().replace(/^\/+/, "");
    if (!name || !/^[A-Za-z0-9_.-]{1,100}\.html?$/.test(name) || p !== "/" + name) return null;
    const s = String(config.get().zaloOA?.verifyContent || "").trim();
    return s.includes("<") ? s : `<!doctype html><html><head>${zaloVerifyMeta()}</head><body></body></html>`;
  }

  async function readUiFile(file: string, res: import("node:http").ServerResponse, cors = {}) {
    try {
      return await fs.promises.readFile(file, "utf8");
    } catch (caught) {
      const e = asError(caught);
      if (!["ENOENT", "ENOTDIR"].includes(e.code || "")) throw e;
      res.writeHead(503, { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ error: "Thiếu tệp giao diện Kênh Chat." }));
      return null;
    }
  }


  // Đường HTTPS cho webhook: đường hầm Cloudflare miễn phí (tunnel/).
  const tunnel = createTunnelState();
  process.on("exit", () => tunnel.proc?.kill());
  startQuickTunnel({ state: tunnel, config, dataDir: DATA, appDir: APP_DIR, port: PORT });

  // Tắt gọn khi ứng dụng dừng: ngắt kênh chat, đóng tunnel và kết nối DB. Timer đã unref nên không giữ tiến trình.
  const stop = async () => {
    unbindBusinessProfile(config);
    unbindKnowledge();
    unbindTourPrices();
    unbindPrompt();
    unbindGaps();
    unbindZaloPersonal();
    unbindPublicOrigin();
    for (const channel of channels.all()) try { channel.stop?.(); } catch { /* kênh đã dừng */ }
    stopQuickTunnel(tunnel);
    postScheduler.stop();
    await knowledgeBase.rag?.close();
    await db.close();
  };

  bindBusinessProfile(config);
  const unbindPublicOrigin = bindPublicOrigin(() => tunnel.origin);
  const unbindPrompt = registerPromptOwner(chatPersonaOwner(replyEngine, patchConfig));
  // shortcut: coi mọi Zalo của Kênh Chat là trùng với Zalo bên Social; so theo uid nếu cần chạy hai tài khoản khác nhau.
  const unbindZaloPersonal = bindZaloPersonal(() => Object.values(zaloAccounts).some((z) => !!z.api || fs.existsSync(z.sessionFile)));
  const unbindTourPrices = bindTourPrices(() => knowledgeBase.priceList);
  // Hộp thư Social đọc chung kho với bot: giá/tồn từ bảng Kho đứng đầu, rồi đến tài liệu.
  const unbindKnowledge = bindKnowledge(async (question) => {
    const product = await erp.findProducts(question);
    const passages = await knowledgeBase.search(question);
    return [...(product ? [{ source: product.source, text: product.text, strong: true }] : []), ...passages].slice(0, 4);
  });
  const unbindGaps = bindKnowledgeGaps(async (days) => (await inbox.listLessons("missing"))
    .filter((l) => Date.now() - Number(l.created_at) <= days * 86400e3)
    .map((l) => ({ id: String(l.id), question: String(l.question) })));
  return { stop, APP_DIR, FRONTEND_BUILD, DATA, PORT, config, getConfig, patchConfig, journal, logEvent, reportError, db, incoming, knowledgeBase, inbox, replyEngine, erp, aiStaff, DASHBOARD_ORIGINS, LICENSE_STATE, checkLicense, ZALO_ACCOUNT_IDS, channels, channelDeps, zaloAccounts, zaloPersonal, zaloOA, recentSends, facebookPage, telegram, webChat, browserPool, postChannels, postScheduler, WEB_RATE, listPostChannels, zaloVerifyMeta, zaloVerifyFile, readUiFile, DIST_DIR, CONFIG_FILE, tunnel };
}

export type AppServices = Awaited<ReturnType<typeof bootstrap>>;
