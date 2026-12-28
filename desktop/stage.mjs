// Dựng thư mục `stage/` cho electron-builder: bản chạy của backend (không có devDependencies) + Node 26.
// Cần đã chạy `npm run build` và `npm run build:web` ở thư mục gốc.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const stage = path.join(import.meta.dirname, "stage");
const app = path.join(stage, "app");
const need = ["dist/backend/server.js", "frontend/build/index.html"];
for (const f of need) if (!fs.existsSync(path.join(root, f))) throw new Error(`Thiếu ${f}. Chạy npm run build && npm run build:web ở thư mục gốc trước.`);
if (process.versions.node.split(".")[0] !== "26") throw new Error(`Cần Node 26 để đóng gói (đang ${process.version}): bản cài dùng đúng Node này.`);

if (stage !== path.resolve(root,"desktop/stage")) throw new Error("Đường dẫn stage không hợp lệ.");
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(app, { recursive: true });

// Chỉ các đầu ra biên dịch và tài nguyên runtime được phép vào bộ cài.
const copy = (from, to = from, filter) => { fs.mkdirSync(path.dirname(path.join(app,to)),{recursive:true}); fs.cpSync(path.join(root, from), path.join(app, to), { recursive: true, filter }); };
const compiled = src => {
  if (fs.statSync(src).isDirectory()) return true;
  const rel = path.relative(path.join(root,"dist"),src).replace(/\.map$/,"");
  if (rel.replaceAll("\\","/") === "backend/modules/chat-hub/client/web-widget.js") return true;
  const source = rel.replace(/\.mjs$/,".mts").replace(/\.js$/,".ts");
  return source !== rel && fs.existsSync(path.join(root,source));
};
copy("dist/backend", "dist/backend", compiled);
copy("dist/shared", "dist/shared", compiled);
// Claude chỉ dành cho máy của chủ dự án: bản phát cho người khác nhận tệp thay thế.
if (process.env.CHANNELCUE_PERSONAL_BUILD !== "1") {
  const claude = path.join(app, "dist/backend/modules/content-review/claude-cli.js");
  if (!fs.existsSync(claude)) throw new Error("Không thấy claude-cli.js để thay");
  fs.copyFileSync(path.join(import.meta.dirname, "claude-stub.js"), claude);
  fs.rmSync(claude + ".map", { force: true });
}
copy("backend/migrations", "backend/migrations", src => fs.statSync(src).isDirectory() || /\.sql$/.test(src));
copy("backend/ops", "backend/ops", src => fs.statSync(src).isDirectory() || /\.json$/.test(src));
copy("backend/modules/social/comment-prompt.txt");
copy("backend/modules/video-studio/src", "backend/modules/video-studio/src", src => fs.statSync(src).isDirectory() || /\.(?:ts|tsx|css|json)$/.test(src));
copy("backend/modules/video-studio/tsconfig.json");
fs.mkdirSync(path.join(app,"frontend/build"),{recursive:true});
copy("frontend/build/index.html");
copy("package.json");
copy("package-lock.json");

console.log("Chép node_modules…");
if (process.platform === "win32") {
  const result = spawnSync("robocopy", [path.join(root,"node_modules"), path.join(app,"node_modules"),
    "/E","/MT:32","/R:1","/W:1","/NFL","/NDL","/NJH","/NJS","/NP","/XD",".cue-*",".cache"], {stdio:"inherit",windowsHide:true});
  if (result.error || result.status === null || result.status >= 8) throw result.error || new Error("Robocopy lỗi " + result.status);
} else fs.cpSync(path.join(root, "node_modules"), path.join(app, "node_modules"), { recursive: true, filter: src => !path.basename(src).startsWith(".cue-") });
console.log("Bỏ devDependencies…");
// --ignore-scripts: giữ nguyên các binary đã tải (ffmpeg, remotion compositor), không chạy lại bước cài.
execFileSync(process.platform === "win32" ? "npm.cmd" : "npm", ["prune", "--omit=dev", "--offline", "--ignore-scripts", "--no-audit", "--no-fund"], { cwd: app, stdio: "inherit", shell: process.platform === "win32" });

const nodeDir = path.join(stage, "node");
fs.mkdirSync(nodeDir, { recursive: true });
fs.copyFileSync(process.execPath, path.join(nodeDir, path.basename(process.execPath)));

const size = (p) => { let n = 0; for (const e of fs.readdirSync(p, { withFileTypes: true, recursive: true })) if (e.isFile()) n += fs.statSync(path.join(e.parentPath, e.name)).size; return n; };
console.log(`stage/app ${(size(app) / 1e6).toFixed(0)} MB, stage/node ${(size(nodeDir) / 1e6).toFixed(0)} MB`);
