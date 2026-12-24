import zlib from "node:zlib";
import readXlsxFile from "read-excel-file/node";

export async function extractPdfText(buffer: Buffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: false });
  try {
    const doc = await task.promise;
    const pages: string[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const textContent = await (await doc.getPage(i)).getTextContent();
      pages.push(textContent.items.map((x) => "str" in x ? x.str + (x.hasEOL ? "\n" : " ") : "").join(""));
    }
    return pages.join("\n\n").replace(/[ \t]{3,}/g, "  ");
  } finally {
    await task.destroy();
  }
}

// Word (.docx) là tệp zip chứa XML: tự mở zip bằng zlib, không cần thư viện.
export function openZip(buffer: Buffer) {
  let end = buffer.length - 22;   // vị trí bản ghi "end of central directory"
  while (end >= 0 && buffer.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("không phải zip");
  const entries = new Map();
  let offset = buffer.readUInt32LE(end + 16);
  for (let i = 0, count = buffer.readUInt16LE(end + 10); i < count; i++) {
    const method = buffer.readUInt16LE(offset + 10), compressedSize = buffer.readUInt32LE(offset + 20), nameLength = buffer.readUInt16LE(offset + 28),
      extraLength = buffer.readUInt16LE(offset + 30), commentLength = buffer.readUInt16LE(offset + 32), localHeader = buffer.readUInt32LE(offset + 42);
    const name = buffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    const dataStart = localHeader + 30 + buffer.readUInt16LE(localHeader + 26) + buffer.readUInt16LE(localHeader + 28), raw = buffer.subarray(dataStart, dataStart + compressedSize);
    entries.set(name, () => (method === 8 ? zlib.inflateRawSync(raw) : raw).toString("utf8"));
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}
export const decodeXmlEntities = (x: string) => x.replace(/&#x([0-9a-f]+);/gi, (_: string, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_: string, d: string) => String.fromCodePoint(+d)).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export function extractDocxText(buffer: Buffer) {
  const xml = openZip(buffer).get("word/document.xml")?.();
  if (!xml) throw new Error("không phải Word");
  const text = (x: string) => x.replace(/<w:tab\/>/g, "\t").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");
  const tableToText = (t: string) => (t.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map((r: string) => (r.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map((c: string) => text(c).trim().replace(/\s*\n\s*/g, " ")).join(" | ")).join("\n") + "\n";
  return decodeXmlEntities(text(xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, tableToText))).replace(/\n{3,}/g, "\n\n").trim();
}

// Excel dùng read-excel-file: ô công thức, ngày và ô trống tự đọc bằng regex rất dễ sai.
export async function extractXlsxText(buffer: Buffer) {
  const sheets = await readXlsxFile(buffer);
  const cell = (v: unknown) => {
    if (!(v instanceof Date)) return String(v ?? "");
    const time = v.toISOString().slice(11, 16);
    return v.toLocaleDateString("vi-VN", { timeZone: "UTC" }) + (time === "00:00" ? "" : ` ${time}`);
  };
  return sheets.map(({ sheet, data }) => {
    const rows = data.filter((row) => row.some((v) => v !== null && v !== "")).map((row) => row.map(cell).join(" | "));
    return `# ${sheet}\n` + rows.join("\n");
  }).join("\n\n");
}
