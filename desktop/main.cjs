// Vỏ desktop: chạy backend ChannelCue (Node 26 đi kèm) ở nền rồi mở dashboard trong cửa sổ app.
// Backend vẫn nghe 127.0.0.1:8788 như bản `npm start`, chỉ máy này truy cập được.
const { app, BrowserWindow, Tray, Menu, shell, dialog, nativeImage, session } = require("electron");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

if (process.env.CHANNELCUE_USER_DATA_DIR) app.setPath("userData", path.resolve(process.env.CHANNELCUE_USER_DATA_DIR));

const PORT = Number(process.env.PORT || 8788);
const ORIGIN = `http://127.0.0.1:${PORT}`;
// Đã đóng gói: backend nằm ở resources/app, Node 26 ở resources/node. Chạy dev (`npm run dev` trong desktop/): dùng repo gốc.
const APP_DIR = app.isPackaged ? path.join(process.resourcesPath, "app") : path.resolve(__dirname, "..");
const NODE_BIN = app.isPackaged ? path.join(process.resourcesPath, "node", process.platform === "win32" ? "node.exe" : "node") : (process.env.CHANNELCUE_NODE || "node");
const DATA_DIR = process.env.CHANNELCUE_DATA_DIR || (app.isPackaged ? path.join(app.getPath("userData"), "data") : path.join(APP_DIR, "data"));
const ICON = path.join(__dirname, "build", "icon.png");

let child = null;
let win = null;
let tray = null;
let quitting = false;
let starting = null;
let startupError = "";
let maintenance = false;
let quitReady = false;
let restartedAt = 0;

// Bộ cài (build/installer.nsh) gọi exe với cờ này để bản đang chạy tự tắt êm trước khi bị ghi đè.
const QUIT_FLAG = "--quit-app";
const exitNow = !app.requestSingleInstanceLock() || process.argv.includes(QUIT_FLAG);
if (exitNow) app.quit();
app.on("second-instance", (_e, argv) => {
  if (!argv.includes(QUIT_FLAG)) return showWindow();
  quitting = true;
  app.quit();
});

// Mọi cửa sổ (kể cả cửa sổ con như báo cáo /lab) chỉ ở lại dashboard; liên kết web/thư mở bằng ứng dụng mặc định, giao thức khác bị bỏ.
const external = (url) => { try { return new URL(url).origin !== ORIGIN; } catch { return false; } };
const openOutside = (url) => { if (/^(https?|mailto|tel):/i.test(url)) shell.openExternal(url); };
app.on("web-contents-created", (_e, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    if (!external(url)) return { action: "allow" };
    openOutside(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (e, url) => { if (external(url)) { e.preventDefault(); openOutside(url); } });
});
// Dashboard chỉ cần chép vào clipboard và xem video toàn màn hình.
const PERMISSIONS = new Set(["clipboard-sanitized-write", "fullscreen"]);

/** Trả thông tin /api/health nếu có ChannelCue đang nghe ở cổng này. */
function health() {
  return new Promise((resolve) => {
    const req = http.get(`${ORIGIN}/api/health`, { timeout: 1500 }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => { try { const j = JSON.parse(body); resolve(j && j.name === "ChannelCue" ? j : null); } catch { resolve(null); } });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
  });
}

const portBusy = () => new Promise((resolve) => {
  const s = net.connect({ port: PORT, host: "127.0.0.1" });
  s.once("connect", () => { s.destroy(); resolve(true); });
  s.once("error", () => resolve(false));
});

async function waitHealthy(ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!child) throw new Error(`Backend đã tắt trước khi sẵn sàng. ${startupError}\nXem nhật ký ở thư mục dữ liệu (logs/desktop-backend.log).`);
    const status = await health();
    // Chỉ cần lõi (Social) sẵn sàng: Chat Hub hoặc Video Studio lỗi thì dashboard hiện ở trang Cảnh báo.
    if (status?.tasks?.booted && status.pid === child?.pid) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Backend không phản hồi sau 60 giây.");
}

/** Ghi log backend; xoay ngay khi quá 5 MB chứ không đợi lần mở app sau. */
function appendLog(chunk) {
  const file = path.join(DATA_DIR, "logs", "desktop-backend.log");
  try { if (fs.statSync(file).size > 5e6) fs.renameSync(file, file + ".old"); } catch { /* chưa có log, hoặc đang bị khoá: ghi tiếp */ }
  try { fs.appendFileSync(file, chunk); } catch { /* đĩa đầy: bỏ dòng này, không làm app sập */ }
}

/** Mọi nơi bật backend đi qua đây để không bao giờ có hai lượt chạy chồng nhau. Trả true nếu vừa bật tiến trình mới. */
function startBackend() {
  return (starting ||= launchBackend().finally(() => { starting = null; }));
}

async function launchBackend() {
  if (await health()) return false; // đã có ChannelCue chạy (ví dụ `npm start`): dùng luôn, không bật bản thứ hai
  if (await portBusy()) throw new Error(`Cổng ${PORT} đang bị chương trình khác dùng. Tắt nó hoặc đặt biến môi trường PORT.`);
  fs.mkdirSync(path.join(DATA_DIR, "logs"), { recursive: true, mode: 0o700 });
  const serverJs = path.join(APP_DIR, "dist", "backend", "server.js");
  if (!fs.existsSync(serverJs)) throw new Error(`Không thấy ${serverJs}. Chạy npm run build trước.`);
  startupError = "";
  child = spawn(NODE_BIN, [`--env-file-if-exists=${path.join(DATA_DIR, ".env")}`, "--enable-source-maps", serverJs], {
    cwd: APP_DIR,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    env: {
      ...process.env,
      PORT: String(PORT),
      REVID_DATA_DIR: DATA_DIR,
      CHAT_HUB_DATA: path.join(DATA_DIR, "chat-hub"),
      VIDEO_STUDIO_DATA: path.join(DATA_DIR, "video-studio"),
    },
  });
  const launched = child;
  launched.stdout.on("data", appendLog);
  launched.stderr.on("data", appendLog);
  launched.on("message", (m) => { if (m?.startupError) startupError = String(m.startupError); });
  launched.on("error", (e) => {
    appendLog(`\n[desktop] không chạy được Node: ${e.message}\n`);
    if (!launched.pid && child === launched) child = null;
  });
  launched.on("exit", (code) => {
    if (child === launched) child = null;
    // Tự tắt (thoát, sao lưu, khởi động lại) hoặc chết lúc khởi động (nơi gọi startBackend báo lỗi).
    if (quitting || launched.expected || !launched.healthy) return;
    tray?.setToolTip("ChannelCue - máy chủ đã dừng");
    const report = () => dialog.showErrorBox("ChannelCue", `Backend đã dừng (mã ${code}). Mở lại ChannelCue hoặc chọn "Khởi động lại máy chủ" ở khay để bật lại. Nhật ký: logs/desktop-backend.log trong thư mục dữ liệu.`);
    // Đang chạy tốt mà sập thì tự bật lại một lần mỗi 10 phút; sập liên tục thì báo người dùng.
    if (Date.now() - restartedAt < 600000) return report();
    restartedAt = Date.now();
    startBackend().then(() => win?.reload(), report);
  });
  try { await waitHealthy(60000); } catch (e) { await stopBackend(); throw e; }
  launched.healthy = true;
  tray?.setToolTip("ChannelCue");
  return true;
}

/** Backend đã chết thì bật lại khi người dùng mở lại app. */
async function reviveBackend() {
  if (child || starting || maintenance || quitting) return;
  try { if (await startBackend()) win?.reload(); }
  catch (e) { dialog.showErrorBox("ChannelCue", e.message); }
}

async function restartBackend() {
  if (starting || maintenance || quitting) return;
  await stopBackend();
  await reviveBackend();
}

/** Flush through the backend's IPC shutdown before falling back to process termination. */
async function stopBackend(force = true) {
  const c = child;
  if (!c || c.exitCode !== null) return true;
  c.expected = true;
  const exited = new Promise(resolve => c.once("exit", () => resolve(true)));
  if (c.connected) c.send("channelcue:shutdown");
  else c.kill("SIGTERM");
  let timeout;
  const result = await Promise.race([exited, new Promise(resolve => { timeout = setTimeout(() => resolve(false), 15000); })]);
  clearTimeout(timeout);
  if (result) return c.exitCode === 0;
  // Không ép tắt: tiến trình còn chạy, lần thoát sau của nó lại được xử lý như sập.
  if (!force) { c.expected = false; return false; }
  try {
    if (process.platform === "win32") { execFileSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" }); if (child === c) child = null; }
    else c.kill("SIGTERM");
  } catch { /* already exited */ }
  return false;
}

function backupCommand(action, folder) {
  return new Promise((resolve, reject) => {
    const cli = path.join(APP_DIR,"dist","backend","backup-cli.js");
    const task = spawn(NODE_BIN, [`--env-file-if-exists=${path.join(DATA_DIR,".env")}`,cli,action,folder], {
      cwd: APP_DIR, windowsHide:true,
      env:{...process.env,REVID_DATA_DIR:DATA_DIR,CHAT_HUB_DATA:path.join(DATA_DIR,"chat-hub"),VIDEO_STUDIO_DATA:path.join(DATA_DIR,"video-studio")},
    });
    let output="", failure="";
    task.stdout.on("data", b => output+=String(b));
    task.stderr.on("data", b => failure+=String(b));
    task.once("error",reject);
    task.once("close",code=>code===0?resolve(output):reject(new Error(failure.trim()||"Thao tác dữ liệu thất bại.")));
  });
}

/** `restart`: bật lại backend sau khi xong (hộp thoại lỗi khởi động tự bật lấy). Trả true nếu thao tác thành công. */
async function maintainData(action, restart = true) {
  if (maintenance || starting || quitting) return false;
  maintenance = true;
  let stopped = false;
  try {
    // Không có tiến trình con mà vẫn có người trả lời: máy chủ bên ngoài. Không ai trả lời: backend của app đã chết, vẫn làm được.
    if (!child && await health()) throw new Error("Hãy thoát máy chủ đang chạy bên ngoài trước khi sao lưu hoặc khôi phục.");
    const selected = await dialog.showOpenDialog({properties:["openDirectory"],title:action==="create"?"Chọn thư mục chứa bản sao":"Chọn thư mục bản sao có manifest.json"});
    if (selected.canceled) return false;
    const folder = action==="create" ? path.join(selected.filePaths[0], "ChannelCue-"+new Date().toISOString().replace(/[:.]/g,"-")) : selected.filePaths[0];
    if (action==="restore") {
      const answer = await dialog.showMessageBox({type:"warning",buttons:["Huỷ","Khôi phục"],defaultId:0,cancelId:0,message:"Khôi phục dữ liệu từ bản sao đã chọn?",detail:"Dữ liệu hiện tại sẽ được đổi tên giữ lại. Các tác vụ đang chạy sẽ dừng."});
      if (answer.response!==1) return false;
    }
    const clean = await stopBackend(false);
    stopped = !child;
    if (!clean) throw new Error("Backend chưa dừng sạch. Chưa thay đổi dữ liệu.");
    const output = await backupCommand(action,folder);
    await dialog.showMessageBox({type:"info",message:action==="create"?"Đã sao lưu":"Đã khôi phục",detail:folder+(action==="restore"?"\nBản dữ liệu cũ được giữ với hậu tố .cc-before-"+ "\n"+output:"\nBản sao chứa dữ liệu phiên và thông tin bí mật. Hãy giữ riêng tư.")});
    return true;
  } catch(e) { dialog.showErrorBox("ChannelCue",e.message); return false; }
  finally {
    try {
      if (stopped && restart) {
        try {await startBackend();win?.reload();} catch(e){dialog.showErrorBox("ChannelCue",e.message);}
      }
    } finally { maintenance=false; }
  }
}

/** Hộp thoại lỗi khởi động: lúc này chưa có khay nên đây là đường duy nhất để khôi phục. Trả true để thử khởi động lại. */
async function recoverFromStartupError(error) {
  for (;;) {
    const { response } = await dialog.showMessageBox({ type: "error", title: "ChannelCue", message: "ChannelCue không khởi động được", detail: error.message, buttons: ["Thoát", "Khôi phục từ bản sao", "Mở thư mục nhật ký"], defaultId: 0, cancelId: 0, noLink: true });
    if (response === 1) { if (await maintainData("restore", false)) return true; }
    else if (response === 2) await shell.openPath(path.join(DATA_DIR, "logs"));
    else return false;
  }
}

function showWindow() {
  if (!tray) return; // còn đang khởi động: whenReady sẽ mở cửa sổ
  void reviveBackend();
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 960, minHeight: 600, show: false,
    title: "ChannelCue", icon: ICON, autoHideMenuBar: true, backgroundColor: "#ffffff",
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once("ready-to-show", () => win.show());
  win.loadURL(`${ORIGIN}/`);
  // Đóng cửa sổ chỉ ẩn xuống khay để lịch đăng bài vẫn chạy; thoát hẳn ở menu khay.
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.on("closed", () => { win = null; });
  // Tắt máy/đăng xuất Windows không phát before-quit: báo backend lưu và tắt ngay.
  win.on("session-end", () => { quitting = true; void stopBackend(false); });
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip("ChannelCue");
  const menu = () => Menu.buildFromTemplate([
    { label: "Mở ChannelCue", click: showWindow },
    { label: "Khởi động cùng máy", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) },
    { label: "Mở thư mục dữ liệu", click: () => shell.openPath(DATA_DIR) },
    { label: "Khởi động lại máy chủ", click: () => void restartBackend() },
    { label: "Sao lưu dữ liệu…", click: () => void maintainData("create") },
    { label: "Khôi phục dữ liệu…", click: () => void maintainData("restore") },
    { type: "separator" },
    { label: "Thoát", click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on("click", showWindow);
}

app.whenReady().then(async () => {
  if (exitNow) return;
  session.defaultSession.setPermissionRequestHandler((_contents, permission, done) => done(PERMISSIONS.has(permission)));
  for (;;) {
    try { await startBackend(); break; }
    catch (e) {
      if (!(await recoverFromStartupError(e))) { quitting = true; app.quit(); return; }
    }
  }
  createTray();
  createWindow();
});

app.on("before-quit", e => {
  if (maintenance) { e.preventDefault(); quitting = false; return; }
  quitting = true;
  if (quitReady || !child) return;
  e.preventDefault();
  void stopBackend().finally(() => { quitReady = true; app.quit(); });
});
// Đóng hết cửa sổ không làm app thoát: backend và khay vẫn chạy.
app.on("window-all-closed", () => {});
