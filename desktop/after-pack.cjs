// electron-builder bỏ qua thư mục node_modules khi chép extraResources, nên chép tay vào resources/app sau khi đóng gói.
const fs = require("node:fs");
const path = require("node:path");

exports.default = async function afterPack(context) {
  const from = path.join(__dirname, "stage", "app", "node_modules");
  const to = path.join(context.appOutDir, "resources", "app", "node_modules");
  if (!fs.existsSync(from)) throw new Error("Thiếu desktop/stage/app/node_modules. Chạy npm run stage trước.");
  fs.cpSync(from, to, { recursive: true });
};
