// Chạy desktop/main.cjs thật với `electron` giả; backend thật (dist/) được bật làm tiến trình con trong thư mục tạm.
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import Module, { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const MAIN = path.resolve(import.meta.dirname, '../../desktop/main.cjs');

type MessageBox = { message?: string; detail?: string; buttons?: string[] };
export type FakeContents = EventEmitter & { open: (url: string) => { action: string } };

function fakeContents(app: EventEmitter): FakeContents {
  let handler = (_: { url: string }) => ({ action: 'allow' });
  const contents = Object.assign(new EventEmitter(), {
    setWindowOpenHandler(next: typeof handler) { handler = next; },
    open: (url: string) => handler({ url }),
  });
  app.emit('web-contents-created', {}, contents);
  return contents;
}

export interface Shell {
  port: number;
  dataDir: string;
  app: EventEmitter & { exited: boolean };
  errors: string[];
  boxes: MessageBox[];
  opened: string[];
  windows: (EventEmitter & { reloads: number; webContents: FakeContents })[];
  tray: { tooltip: string; menu: { label?: string; click?: () => void }[] };
  permissions?: (contents: unknown, permission: string, done: (ok: boolean) => void) => void;
  /** Trả lời hộp thoại và thư mục được chọn; test gán trước khi cần. */
  answer: (box: MessageBox) => number;
  folder: string;
  health: () => Promise<{ pid: number; ok: boolean; tasks?: { booted?: boolean }; apps?: Record<string, { ok: boolean }> } | null>;
  close: () => Promise<void>;
}

export async function waitFor<T>(check: () => T | Promise<T>, label: string, ms = 30_000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error('Quá hạn chờ: ' + label);
    await new Promise((ok) => setTimeout(ok, 100));
  }
}

const freePort = () => new Promise<number>((ok) => {
  const probe = net.createServer().listen(0, '127.0.0.1', () => { const { port } = probe.address() as net.AddressInfo; probe.close(() => ok(port)); });
});

export async function startShell(options: { dataDir?: string; argv?: string[]; answer?: Shell['answer']; folder?: string } = {}): Promise<Shell> {
  const port = await freePort();
  const dataDir = options.dataDir ?? mkdtempSync(path.join(os.tmpdir(), 'cc-shell-'));
  Object.assign(process.env, { PORT: String(port), CHANNELCUE_DATA_DIR: dataDir, CHANNELCUE_NODE: process.execPath, KHONG_DUONG_HAM: '1' });
  for (const key of ['CHANNELCUE_DB', 'CHANNELCUE_USER_DATA_DIR', 'LOG_DIR', 'GEMINI_API_KEY', 'REVIDAPI_KEY', 'BUFFER_API_KEY', 'TU_VAN_HANH', 'TU_VAN_HANH_DEMO', 'KENH_BANG_DIR']) delete process.env[key];

  const app = Object.assign(new EventEmitter(), {
    exited: false,
    isPackaged: false,
    requestSingleInstanceLock: () => true,
    setPath() {},
    getPath: () => dataDir,
    getLoginItemSettings: () => ({ openAtLogin: false }),
    setLoginItemSettings() {},
    whenReady: () => Promise.resolve(),
    quit() {
      let prevented = false;
      app.emit('before-quit', { preventDefault: () => { prevented = true; } });
      if (!prevented) app.exited = true;
    },
  });
  const shell = { port, dataDir, app, errors: [] as string[], boxes: [] as MessageBox[], opened: [] as string[], windows: [], tray: { tooltip: '', menu: [] }, folder: options.folder ?? '', answer: options.answer ?? (() => 0) } as unknown as Shell;

  class BrowserWindow extends EventEmitter {
    reloads = 0;
    webContents = fakeContents(app);
    constructor() { super(); shell.windows.push(this); }
    loadURL() {} reload() { this.reloads++; } isMinimized() { return false; } restore() {} show() {} focus() {} hide() {}
  }
  class Tray extends EventEmitter {
    setToolTip(text: string) { shell.tray.tooltip = text; }
    setContextMenu(menu: Shell['tray']['menu']) { shell.tray.menu = menu; }
  }
  const electron = {
    app, BrowserWindow, Tray,
    Menu: { buildFromTemplate: (items: unknown) => items },
    nativeImage: { createFromPath: () => ({ resize: () => ({}) }) },
    shell: { openExternal: async (url: string) => { shell.opened.push(url); }, openPath: async (p: string) => { shell.opened.push(p); return ''; } },
    session: { defaultSession: { setPermissionRequestHandler: (handler: Shell['permissions']) => { shell.permissions = handler; } } },
    dialog: {
      showErrorBox: (_title: string, message: string) => { shell.errors.push(message); },
      showMessageBox: async (box: MessageBox) => { shell.boxes.push(box); return { response: shell.answer(box) }; },
      showOpenDialog: async () => ({ canceled: !shell.folder, filePaths: [shell.folder] }),
    },
  };

  const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown };
  const load = loader._load;
  loader._load = function (request, ...rest) { return request === 'electron' ? electron : load.call(this, request, ...rest); };
  const argv = process.argv;
  process.argv = [...argv, ...(options.argv ?? [])];
  try {
    delete require.cache[MAIN];
    require(MAIN);
  } finally {
    loader._load = load;
    process.argv = argv;
  }

  shell.health = async () => {
    try { return await (await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) })).json(); } catch { return null; }
  };
  shell.close = async () => {
    const pid = (await shell.health())?.pid;
    if (!app.exited) app.quit();
    await waitFor(() => app.exited, 'app thoát', 20_000).catch(() => { if (pid) process.kill(pid); });
    await waitFor(async () => !(await shell.health()), 'backend tắt', 20_000);
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  return shell;
}
