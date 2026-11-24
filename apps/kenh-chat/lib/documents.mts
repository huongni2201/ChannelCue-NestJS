import zlib from "node:zlib";

export async function extractPdfText(du) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjs.getDocument({ data: new Uint8Array(du), isEvalSupported: false, useSystemFonts: false }).promise;
  const page = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    page.push(tc.items.map((x) => (x.str || "") + (x.hasEOL ? "\n" : " ")).join(""));
  }
  await doc.destroy();
  return page.join("\n\n").replace(/[ \t]{3,}/g, "  ");
}

// Word (.docx) và Excel (.xlsx) là tệp zip chứa XML: tự mở zip bằng zlib, không cần thư viện.
export function openZip(du) {
  let e = du.length - 22;
  while (e >= 0 && du.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("không phải zip");
  const file = new Map();
  let o = du.readUInt32LE(e + 16);
  for (let i = 0, n = du.readUInt16LE(e + 10); i < n; i++) {
    const type = du.readUInt16LE(o + 10), nen = du.readUInt32LE(o + 20), dt = du.readUInt16LE(o + 28),
      ex = du.readUInt16LE(o + 30), cm = du.readUInt16LE(o + 32), head = du.readUInt32LE(o + 42);
    const name = du.toString("utf8", o + 46, o + 46 + dt);
    const bd = head + 30 + du.readUInt16LE(head + 26) + du.readUInt16LE(head + 28), raw = du.subarray(bd, bd + nen);
    file.set(name, () => (type === 8 ? zlib.inflateRawSync(raw) : raw).toString("utf8"));
    o += 46 + dt + ex + cm;
  }
  return file;
}
export const decodeXmlEntities = (x) => x.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

export function extractDocxText(du) {
  const xml = openZip(du).get("word/document.xml")?.();
  if (!xml) throw new Error("không phải Word");
  const text = (x) => x.replace(/<w:tab\/>/g, "\t").replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");
  const bang = (t) => (t.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []).map((r) => (r.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map((c) => text(c).trim().replace(/\s*\n\s*/g, " ")).join(" | ")).join("\n") + "\n";
  return decodeXmlEntities(text(xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, bang))).replace(/\n{3,}/g, "\n\n").trim();
}

export function extractXlsxText(du) {
  const z = openZip(du), chung = [];
  const ss = z.get("xl/sharedStrings.xml")?.() || "";
  for (const si of ss.match(/<si>[\s\S]*?<\/si>/g) || []) chung.push(decodeXmlEntities((si.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
  const sheetName = [...(z.get("xl/workbook.xml")?.() || "").matchAll(/<sheet [^>]*name="([^"]*)"/g)].map((m) => decodeXmlEntities(m[1]));
  const list = [...z.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
  return list.map((k, i) => {
    const dong = (z.get(k)().match(/<row[\s\S]*?<\/row>/g) || []).map((r) => (r.match(/<c [\s\S]*?(?:\/>|<\/c>)/g) || []).map((c) => {
      const v = c.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? c.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? "";
      return /t="s"/.test(c) ? chung[+v] ?? "" : decodeXmlEntities(v);
    }).join(" | ")).filter((x) => x.replace(/[ |]/g, ""));
    return `# ${sheetName[i] || "Sheet " + (i + 1)}\n` + dong.join("\n");
  }).join("\n\n");
}
