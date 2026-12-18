// Chạy dist/backend/server.js — đúng đường khởi động production (một NestFactory.create, một listener) — trong tiến trình con
// với dữ liệu tạm và schema test, nghe cổng ngẫu nhiên. Server có timer và pool PostgreSQL nên test kill tiến trình khi xong.
import { fork } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { voiSchema } from './db.mts';

const freePort = () => new Promise<number>((ok) => {
  const probe = net.createServer();
  probe.listen(0, '127.0.0.1', () => { const { port } = probe.address() as net.AddressInfo; probe.close(() => ok(port)); });
});

/** `chatHubConfig` ghi vào cau-hinh.json của Kênh Chat trước khi khởi động. */
export async function startMainServer(schema: string, chatHubConfig: object = {}) {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), 'channelcue-main-'));
  writeFileSync(path.join(dataDir, 'cau-hinh.json'), JSON.stringify(chatHubConfig));
  const port = await freePort();
  return voiSchema(schema, async () => {
    const env = { ...process.env, KHONG_DUONG_HAM: '1', KENH_DATA: dataDir, PORT: String(port) };
    for (const k of ['BUFFER_API_KEY', 'TU_VAN_HANH', 'KENH_BANG_DIR']) delete env[k];
    const child = fork(path.join(import.meta.dirname, '../../dist/backend/server.js'), { env, execArgv: [], silent: true });
    let output = '';
    child.stdout!.on('data', (b) => { output += b; });
    child.stderr!.on('data', (b) => { output += b; });
    let exited = false;
    child.once('exit', () => { exited = true; });
    const base = `http://127.0.0.1:${port}`;
    const deadline = Date.now() + 60_000;
    for (;;) {
      if (exited) throw new Error('server thoát sớm:\n' + output.slice(-2000));
      if (Date.now() > deadline) { child.kill(); throw new Error('server không sẵn sàng sau 60s:\n' + output.slice(-2000)); }
      try {
        // 200 khi Social boot xong và mọi module nghiệp vụ (Chat Hub, Video Studio) báo sẵn sàng.
        if ((await fetch(base + '/api/health', { signal: AbortSignal.timeout(2000) })).status === 200) break;
      } catch { /* chưa mở cổng */ }
      await new Promise((ok) => setTimeout(ok, 250));
    }
    return {
      base,
      port,
      output: () => output,
      close: async () => {
        if (!exited) { child.kill(); await new Promise((ok) => child.once('exit', ok)); }
        rmSync(dataDir, { recursive: true, force: true });
      },
    };
  });
}
