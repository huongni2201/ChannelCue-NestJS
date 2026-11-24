import { inflateRawSync } from "node:zlib";

const MAX_ZIP_BYTES = 5 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;   // tổng dung lượng giải nén của cả zip, không phải từng file

const broken = () => new Error("File zip hỏng");

/** Đọc zip trong bộ nhớ (method 0 = stored, 8 = deflate). Không ghi gì ra đĩa. */
export function readZip(buf: Buffer, { maxBytes = MAX_ZIP_BYTES, maxUnpackedBytes = MAX_UNPACKED_BYTES }: { maxBytes?: number; maxUnpackedBytes?: number } = {}): { name: string; data: Buffer }[] {
  if (buf.length > maxBytes) throw new Error(`Zip lớn quá ${Math.round(maxBytes / 1024 / 1024)} MB`);

  // EOCD nằm ở cuối file; comment dài tối đa 65535 byte nên chỉ cần quét ngược chừng đó.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Dữ liệu tải về không phải file zip");

  const inside = (pos: number, len: number) => { if (pos < 0 || len < 0 || pos + len > buf.length) throw broken(); };
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  let unpacked = 0;
  const out: { name: string; data: Buffer }[] = [];
  for (let n = 0; n < count; n++) {
    inside(p, 46);
    if (buf.readUInt32LE(p) !== 0x02014b50) throw broken();
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localAt = buf.readUInt32LE(p + 42);
    inside(p + 46, nameLen);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;

    inside(localAt, 30);
    const dataAt = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28);
    inside(dataAt, compSize);
    const raw = buf.subarray(dataAt, dataAt + compSize);

    let data: Buffer;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) {
      // Mỗi file chỉ được dùng phần ngân sách còn lại: nhiều mục trỏ chung một khối nén cũng không vượt tổng.
      try { data = inflateRawSync(raw, { maxOutputLength: Math.max(1, maxUnpackedBytes - unpacked) }); }
      catch (err) {
        if ((err as { code?: string }).code === "ERR_BUFFER_TOO_LARGE") throw new Error("Zip giải nén quá lớn");
        throw broken();
      }
    } else throw new Error(`File zip dùng kiểu nén lạ (${method})`);

    unpacked += data.length;
    if (unpacked > maxUnpackedBytes) throw new Error("Zip giải nén quá lớn");
    out.push({ name, data });
  }
  return out;
}
