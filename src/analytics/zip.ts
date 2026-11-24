import { inflateRawSync } from "node:zlib";

const MAX_ZIP_BYTES = 5 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;   // chặn zip bom: 5 MB nén không được nở ra quá 20 MB

/** Đọc zip trong bộ nhớ (method 0 = stored, 8 = deflate). Không ghi gì ra đĩa. */
export function readZip(buf: Buffer, { maxBytes = MAX_ZIP_BYTES }: { maxBytes?: number } = {}): { name: string; data: Buffer }[] {
  if (buf.length > maxBytes) throw new Error(`Zip lớn quá ${Math.round(maxBytes / 1024 / 1024)} MB`);

  // EOCD nằm ở cuối file; comment dài tối đa 65535 byte nên chỉ cần quét ngược chừng đó.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Dữ liệu tải về không phải file zip");

  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: { name: string; data: Buffer }[] = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error("File zip hỏng (thư mục trung tâm)");
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localAt = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;

    const dataAt = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28);
    const raw = buf.subarray(dataAt, dataAt + compSize);
    if (method === 0) out.push({ name, data: Buffer.from(raw) });
    else if (method === 8) out.push({ name, data: inflateRawSync(raw, { maxOutputLength: MAX_UNPACKED_BYTES }) });
    else throw new Error(`File zip dùng kiểu nén lạ (${method})`);
  }
  return out;
}
