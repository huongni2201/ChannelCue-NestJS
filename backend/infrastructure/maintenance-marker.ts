import fs from 'node:fs';
import os from 'node:os';

/** Tệp đánh dấu đang sao lưu/khôi phục cạnh database: `{action, pid}`. */
export const maintenancePath = (database: string) => database + '.maintenance';
export type MaintenanceAction = 'create' | 'restore';

function isAlive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

/** Còn thao tác dữ liệu thì ném lỗi. Marker sao lưu của tiến trình đã chết được dọn vì sao lưu không sửa dữ liệu gốc. */
export function assertNoMaintenance(database: string) {
  const marker = maintenancePath(database);
  let text: string;
  let writtenAt: number;
  try {
    text = fs.readFileSync(marker, 'utf8');
    writtenAt = fs.statSync(marker).mtimeMs;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw e;
  }
  let owner: { action?: unknown; pid?: unknown } = {};
  try { owner = JSON.parse(text) ?? {}; } catch { /* marker rỗng của bản cũ */ }
  // Marker ghi trước lần khởi động máy gần nhất thì pid đó đã bị cấp lại cho tiến trình khác.
  const running = typeof owner.pid === 'number' && writtenAt > Date.now() - os.uptime() * 1000 && isAlive(owner.pid);
  if (running) throw new Error('Đang sao lưu hoặc khôi phục dữ liệu.');
  if (owner.action === 'create') { fs.rmSync(marker, { force: true }); return; }
  throw new Error(`Thao tác khôi phục dữ liệu trước đó bị gián đoạn. Đóng ChannelCue, đối chiếu các tệp và thư mục có hậu tố .cc-before-... cạnh dữ liệu (dữ liệu hiện tại thiếu thì đổi tên chúng về như cũ), rồi xoá tệp ${marker}`);
}
