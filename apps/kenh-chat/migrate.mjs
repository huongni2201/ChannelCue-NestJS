// Run from the ChannelCue root. Match the embedded server's legacy data directory.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { moKho } from "./kho-tai-lieu.mjs";

const old = path.join(os.homedir(), ".revidapi", "kenh-chat", "data");
const local = fileURLToPath(new URL("./data/", import.meta.url));
const dir = process.env.KENH_DATA || (fs.existsSync(old) ? old : local);
if (!fs.existsSync(path.join(dir, "kho.db"))) {
  throw new Error("Không tìm thấy kho.db trong " + dir + ". Kiểm tra KENH_DATA trước khi nhập.");
}
const db = await moKho(dir);
try {
  for (const table of ["cuoc", "tin", "tai_lieu", "doan", "nho_khach", "hoc", "erp", "erp_dem"]) {
    const { n } = await db.get(`SELECT count(*) AS n FROM ${table}`);
    console.log(`${table}: ${n}`);
  }
  console.log("Đã kiểm tra dữ liệu Kênh Chat trong PostgreSQL.");
} finally { await db.close(); }
