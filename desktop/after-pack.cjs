// electron-builder bỏ qua thư mục node_modules khi chép extraResources, nên chép tay vào resources/app sau khi đóng gói.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

exports.default = async function afterPack(context) {
  const from = path.join(__dirname, "stage", "app", "node_modules");
  const to = path.join(context.appOutDir, "resources", "app", "node_modules");
  if (!fs.existsSync(from)) throw new Error("Thiếu desktop/stage/app/node_modules. Chạy npm run stage trước.");
  if (process.platform === "win32") {
    const result = spawnSync("robocopy",[from,to,"/E","/MT:32","/R:1","/W:1","/NFL","/NDL","/NJH","/NJS","/NP"],{stdio:"inherit",windowsHide:true});
    if (result.error || result.status === null || result.status >= 8) throw result.error || new Error("Robocopy lỗi " + result.status);
  } else fs.cpSync(from, to, { recursive: true });
};
