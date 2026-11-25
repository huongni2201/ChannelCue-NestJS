// Dựng thư mục `stage/` cho electron-builder: bản chạy của backend (không có devDependencies) + Node 26.
// Cần đã chạy `npm run build` và `npm run build:web` ở thư mục gốc.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const stage = path.join(import.meta.dirname, "stage");
const app = path.join(stage, "app");
const need = ["dist/backend/server.js", "frontend/build/index.html", "frontend/assets/channelcue-extension.zip"];
for (const f of need) if (!fs.existsSync(path.join(root, f))) throw new Error(`Thiếu ${f}. Chạy npm run build && npm run build:web ở thư mục gốc trước.`);
if (process.versions.node.split(".")[0] !== "26") throw new Error(`Cần Node 26 để đóng gói (đang ${process.version}): bản cài dùng đúng Node này.`);

fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(app, { recursive: true });

// Dữ liệu chạy của video-studio và chat-hub nằm trong thư mục người dùng, không đóng gói.
const skip = new Set(["node_modules", ".git"].map((n) => n));
const runtimeData = ["video-studio/output", "video-studio/products", "video-studio/preview", "video-studio/store", "video-studio/tmp", "video-studio/khoa", "video-studio/lich.json", "chat-hub/data"]
  .map((p) => path.join(root, "backend", "modules", p));
const copy = (from, to, filter) => fs.cpSync(path.join(root, from), path.join(app, to ?? from), { recursive: true, filter });

copy("dist");
copy("backend", "backend", (src) => !skip.has(path.basename(src)) && !runtimeData.includes(src));
copy("frontend/build");
copy("frontend/assets");
copy("shared");
copy("package.json");
copy("package-lock.json");

console.log("Chép node_modules…");
fs.cpSync(path.join(root, "node_modules"), path.join(app, "node_modules"), { recursive: true });
console.log("Bỏ devDependencies…");
// --ignore-scripts: giữ nguyên các binary đã tải (ffmpeg, remotion compositor), không chạy lại bước cài.
execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["prune", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: app, stdio: "inherit", shell: process.platform === "win32" });

const nodeDir = path.join(stage, "node");
fs.mkdirSync(nodeDir, { recursive: true });
fs.copyFileSync(process.execPath, path.join(nodeDir, path.basename(process.execPath)));

const size = (p) => { let n = 0; for (const e of fs.readdirSync(p, { withFileTypes: true, recursive: true })) if (e.isFile()) n += fs.statSync(path.join(e.parentPath, e.name)).size; return n; };
console.log(`stage/app ${(size(app) / 1e6).toFixed(0)} MB, stage/node ${(size(nodeDir) / 1e6).toFixed(0)} MB`);
