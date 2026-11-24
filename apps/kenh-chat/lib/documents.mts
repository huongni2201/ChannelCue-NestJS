import zlib from "node:zlib";

export async function extractPdfText(buffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const textContent = await (await doc.getPage(i)).getTextContent();
    pages.push(textContent.items.map((x) => (x.str || "") + (x.hasEOL ? "\n" : " ")).join(""));
  }
  await doc.destroy();
  return pages.join("\n\n").replace(/[ \t]{3,}/g, "  ");
}

// Word (.docx) và Excel (.xlsx) là tệp zip chứa XML: tự mở zip bằng zlib, không cần thư viện.
export function openZip(buffer) {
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
export const decodeXmlEntities = (x) => x.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export function extractDocxText(buffer) {
  const xml = openZip(buffer).get("word/document.xml")?.();
  if (!xml) throw new Error("không phải Word");
  const text = (x) => x.replace(/<w:tab\/>/g, "\t").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");
  const tableToText = (t) => (t.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map((r) => (r.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map((c) => text(c).trim().replace(/\s*\n\s*/g, " ")).join(" | ")).join("\n") + "\n";
  return decodeXmlEntities(text(xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, tableToText))).replace(/\n{3,}/g, "\n\n").trim();
}

export function extractXlsxText(buffer) {
  const z = openZip(buffer), sharedStrings = [];
  const sharedXml = z.get("xl/sharedStrings.xml")?.() || "";
  for (const si of sharedXml.match(/<si>[\s\S]*?<\/si>/g) || []) sharedStrings.push(decodeXmlEntities((si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
  const sheetName = [...(z.get("xl/workbook.xml")?.() || "").matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => decodeXmlEntities(m[1]));
  const sheetFiles = [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
  return sheetFiles.map((k, i) => {
    const rows = (z.get(k)().match(/<row[\s\S]*?<\/row>/g) || []).map((r) => (r.match(/<c [\s\S]*?(?:\/>|<\/c>)/g) || []).map((c) => {
      const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? "";
      return /t="s"/.test(c) ? sharedStrings[+v] ?? "" : decodeXmlEntities(v);
    }).join(" | ")).filter((x) => x.replace(/[ |]/g, ""));
    return `# ${sheetName[i] || "Sheet " + (i + 1)}\n` + rows.join("\n");
  }).join("\n\n");
}
