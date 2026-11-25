// Build extension: mỗi điểm vào một lần Vite (content script không dùng được `import` nên phải là IIFE,
// riêng service worker là ES module), chép static/ vào dist/, rồi ghi zip cho dashboard.
import { crc32, deflateRawSync } from "node:zlib";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { build } from "vite";

const root = import.meta.dirname;
const dist = path.join(root, "dist");
const zipPath = path.join(root, "..", "dashboard", "assets", "channelcue-extension.zip");

const entries = [
  { name: "background", entry: "src/background/index.ts", format: "es" },
  { name: "content", entry: "src/content/index.ts", format: "iife" },
  { name: "scan", entry: "src/content/scan/index.ts", format: "iife" },
  { name: "net-hook", entry: "src/content/net-hook.ts", format: "iife" },
  { name: "popup", entry: "src/popup/index.ts", format: "iife" },
  { name: "options", entry: "src/options/index.ts", format: "iife" },
] as const;

await rm(dist, { recursive: true, force: true });
for (const { name, entry, format } of entries) {
  await build({
    root,
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    build: {
      outDir: dist,
      emptyOutDir: false,
      minify: false, // dễ đọc khi gỡ lỗi trong chrome://extensions
      lib: { entry: path.join(root, entry), formats: [format], name: `cc_${name.replace(/\W/g, "_")}`, fileName: () => `${name}.js` },
    },
  });
}
await cp(path.join(root, "static"), dist, { recursive: true });

// Zip tái lập được: tên tệp sắp xếp, mtime cố định → build lại không làm bẩn git.
async function listFiles(dir: string, base = ""): Promise<string[]> {
  const out: string[] = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...(await listFiles(path.join(dir, e.name), rel)));
    else out.push(rel);
  }
  return out.sort();
}

const DOS_TIME = 0;
const DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1; // 2026-01-01
const u16 = (n: number) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0); return b; };

const locals: Buffer[] = [];
const centrals: Buffer[] = [];
let offset = 0;
for (const rel of await listFiles(dist)) {
  const data = await readFile(path.join(dist, rel));
  const name = Buffer.from(rel);
  const packed = deflateRawSync(data, { level: 9 });
  const crc = crc32(data);
  const head = Buffer.concat([u32(0x04034b50), u16(20), u16(0x0800), u16(8), u16(DOS_TIME), u16(DOS_DATE), u32(crc), u32(packed.length), u32(data.length), u16(name.length), u16(0), name]);
  centrals.push(Buffer.concat([u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(8), u16(DOS_TIME), u16(DOS_DATE), u32(crc), u32(packed.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(offset), name]));
  locals.push(head, packed);
  offset += head.length + packed.length;
}
const central = Buffer.concat(centrals);
const end = Buffer.concat([u32(0x06054b50), u16(0), u16(0), u16(centrals.length), u16(centrals.length), u32(central.length), u32(offset), u16(0)]);
await mkdir(path.dirname(zipPath), { recursive: true });
await writeFile(zipPath, Buffer.concat([...locals, central, end]));
console.log(`extension: dist/ (${centrals.length} tệp) → ${path.relative(process.cwd(), zipPath)}`);
