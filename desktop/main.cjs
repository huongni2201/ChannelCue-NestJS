// Vỏ desktop: chạy backend ChannelCue (Node 26 đi kèm) ở nền rồi mở dashboard trong cửa sổ app.
// Backend vẫn nghe 127.0.0.1:8788 như bản `npm start`, nên extension Chrome nối vào y như cũ.
const { app, BrowserWindow, Tray, Menu, shell, dialog, nativeImage } = require("electron");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");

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
let logStream = null;

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => showWindow());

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
    if (!child) throw new Error("Backend đã tắt trước khi sẵn sàng. Xem nhật ký ở thư mục dữ liệu (logs/desktop-backend.log).");
    if (await health()) return;
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Backend không phản hồi sau 60 giây.");
}

async function startBackend() {
  if (await health()) return; // đã có ChannelCue chạy (ví dụ `npm start`): dùng luôn, không bật bản thứ hai
  if (await portBusy()) throw new Error(`Cổng ${PORT} đang bị chương trình khác dùng. Tắt nó hoặc đặt biến môi trường PORT.`);
  fs.mkdirSync(path.join(DATA_DIR, "logs"), { recursive: true, mode: 0o700 });
  const logFile = path.join(DATA_DIR, "logs", "desktop-backend.log");
  try { if (fs.statSync(logFile).size > 5e6) fs.renameSync(logFile, logFile + ".old"); } catch { /* chưa có log */ }
  logStream = fs.createWriteStream(logFile, { flags: "a" });
  const serverJs = path.join(APP_DIR, "dist", "backend", "server.js");
  if (!fs.existsSync(serverJs)) throw new Error(`Không thấy ${serverJs}. Chạy npm run build trước.`);
  child = spawn(NODE_BIN, [`--env-file-if-exists=${path.join(DATA_DIR, ".env")}`, "--enable-source-maps", serverJs], {
    cwd: APP_DIR,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      PORT: String(PORT),
      REVID_DATA_DIR: DATA_DIR,
      KENH_DATA: path.join(DATA_DIR, "chat-hub"),
      VIDEO_STUDIO_DATA: path.join(DATA_DIR, "video-studio"),
    },
  });
  child.stdout.pipe(logStream, { end: false });
  child.stderr.pipe(logStream, { end: false });
  child.on("error", (e) => { logStream.write(`\n[desktop] không chạy được Node: ${e.message}\n`); });
  child.on("exit", (code) => {
    child = null;
    if (!quitting) dialog.showErrorBox("ChannelCue", `Backend đã dừng (mã ${code}). Xem logs/desktop-backend.log trong thư mục dữ liệu.`);
  });
  await waitHealthy(60000);
}

/** Tắt cả cây tiến trình (backend + cloudflared + trình duyệt do backend mở). */
function stopBackend() {
  const c = child;
  child = null;
  if (!c || c.exitCode !== null) return;
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { stdio: "ignore" });
    else c.kill("SIGTERM");
  } catch { /* đã thoát */ }
}

function showWindow() {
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
  // Liên kết ra ngoài dashboard mở bằng trình duyệt mặc định, không mở trong app.
  const external = (url) => { try { return new URL(url).origin !== ORIGIN; } catch { return false; } };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (external(url)) shell.openExternal(url);
    return { action: external(url) ? "deny" : "allow" };
  });
  win.webContents.on("will-navigate", (e, url) => { if (external(url)) { e.preventDefault(); shell.openExternal(url); } });
  // Đóng cửa sổ chỉ ẩn xuống khay để lịch đăng bài vẫn chạy; thoát hẳn ở menu khay.
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); } });
  win.on("closed", () => { win = null; });
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip("ChannelCue");
  const menu = () => Menu.buildFromTemplate([
    { label: "Mở ChannelCue", click: showWindow },
    { label: "Khởi động cùng máy", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) },
    { label: "Mở thư mục dữ liệu", click: () => shell.openPath(DATA_DIR) },
    { type: "separator" },
    { label: "Thoát", click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on("click", showWindow);
}

app.whenReady().then(async () => {
  try {
    await startBackend();
  } catch (e) {
    dialog.showErrorBox("ChannelCue không khởi động được", e.message);
    quitting = true;
    stopBackend();
    app.quit();
    return;
  }
  createTray();
  createWindow();
});

app.on("before-quit", () => { quitting = true; stopBackend(); });
// Đóng hết cửa sổ không làm app thoát: backend và khay vẫn chạy.
app.on("window-all-closed", () => {});
