// Kiểm tra và lưu tệp kết quả. Chỉ đọc thông số: không chuyển mã, không sửa byte nào của tệp AI trả về.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promisify } from 'node:util';
import type { VideoOutput } from '../../../../shared/video-jobs.js';
import { PRODUCTS_DIR } from '../service.mjs';
import { reject } from './contracts.mjs';

const run = promisify(execFile);
const remotion = () => path.join(path.dirname(createRequire(import.meta.url).resolve('@remotion/cli/package.json')), 'remotion-cli.js');
const EXT: Record<string, string> = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov' };
const MAX_BYTES = 500 * 1024 * 1024;

export interface VideoInfo { durationSec: number; width: number; height: number; hasAudio: boolean }

/** `null`: tệp không phải video dùng được. `'unrunnable'`: không chạy nổi ffprobe, chưa biết tệp ra sao. */
export async function probeVideo(file: string): Promise<VideoInfo | null | 'unrunnable'> {
  try {
    const { stdout } = await run(process.execPath, [remotion(), 'ffprobe', '-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', path.resolve(file)], { timeout: 60_000 });
    const data = JSON.parse(stdout) as { format?: { duration?: string }; streams?: { codec_type?: string; width?: number; height?: number }[] };
    const video = data.streams?.find((s) => s.codec_type === 'video');
    const durationSec = Number(data.format?.duration);
    if (!video?.width || !video.height || !(durationSec > 0)) return null;
    return { durationSec, width: video.width, height: video.height, hasAudio: !!data.streams?.some((s) => s.codec_type === 'audio') };
  } catch (error) {
    // Chỉ mã thoát bình thường (1..255) mới là ffprobe chê tệp. Quá giờ, không khởi chạy được (`code` dạng chữ),
    // sập (mã lỗi Windows, mã âm) hay chết vì tín hiệu (thoát 0, không có JSON) đều chưa biết gì về tệp.
    // shortcut: ffprobe đi kèm Remotion bị chặn vẫn báo mã thoát như tệp hỏng; tách nếu gọi thẳng ffprobe.
    const { code } = error as { code?: unknown };
    return typeof code === 'number' && code > 0 && code <= 255 ? null : 'unrunnable';
  }
}

export function outputWarnings(info: VideoInfo | null | 'unrunnable', output: VideoOutput): string[] {
  if (!info || info === 'unrunnable') return ['Không đọc được thông số video'];
  const out: string[] = [];
  if (Math.abs(info.durationSec - output.durationSec) > Math.max(1, output.durationSec * 0.1)) {
    out.push(`Thời lượng ${info.durationSec.toFixed(1)} giây, yêu cầu ${output.durationSec} giây`);
  }
  const [w, h] = output.aspectRatio.split(':').map(Number);
  if (Math.abs(info.width / info.height / (w / h) - 1) > 0.03) out.push(`Khung hình ${info.width}×${info.height}, yêu cầu ${output.aspectRatio}`);
  if (output.audio !== 'none' && !info.hasAudio) out.push('Video không có tiếng');
  return out;
}

export const projectDir = (projectId: string) => path.join(PRODUCTS_DIR, projectId);

/** Tên tệp cố định theo việc: app tắt giữa lúc đổi tên và ghi DB thì lần mở sau vẫn nhận lại được. */
export const findResultFile = (projectId: string, jobId: string) =>
  Object.values(EXT).map((ext) => `ai-${jobId}${ext}`).find((name) => fs.existsSync(path.join(projectDir(projectId), name)));

/** Bỏ tệp của lượt trước để không bị nhận nhầm làm kết quả của lượt mới. */
export function removeResultFiles(projectId: string, jobId: string) {
  for (const ext of Object.values(EXT)) fs.rmSync(path.join(projectDir(projectId), `ai-${jobId}${ext}`), { force: true });
}

/** Kiểu chung chung (blob tải qua trang) thì nhận dạng theo byte đầu. */
const sniff = (buf: Buffer) => (buf.subarray(4, 8).toString('latin1') === 'ftyp' ? '.mp4' : buf.subarray(0, 4).toString('hex') === '1a45dfa3' ? '.webm' : undefined);

export async function saveResultFile(projectId: string, jobId: string, media: { buf: Buffer; type: string }) {
  const type = media.type.split(';')[0].trim().toLowerCase();
  const ext = EXT[type] ?? (type.endsWith('/octet-stream') ? sniff(media.buf) : undefined);
  if (!ext) throw reject('bad_file', 'Nhà cung cấp không trả tệp video');
  if (!media.buf.length || media.buf.length > MAX_BYTES) throw reject('bad_file', 'Tệp video rỗng hoặc quá 500MB');
  const dir = projectDir(projectId);
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `ai-${jobId}${ext}`;
  const tmp = path.join(dir, `.${fileName}`);
  try {
    fs.writeFileSync(tmp, media.buf);
    const info = await probeVideo(tmp);
    if (!info) throw reject('bad_file', 'Tệp nhận được hỏng hoặc không có hình');
    fs.renameSync(tmp, path.join(dir, fileName));
    return { fileName, info };
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
