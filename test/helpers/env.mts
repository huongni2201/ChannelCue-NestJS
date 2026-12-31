// Nạp trước mọi test (`npm test`): dữ liệu và khoá mã hoá nằm ở thư mục tạm, không đụng `data/` của checkout,
// và không test nào cầm khoá API thật của máy.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const dir = mkdtempSync(path.join(tmpdir(), "cc-env-"));
process.env.REVID_DATA_DIR = dir;
process.env.VIDEO_STUDIO_DATA = path.join(dir, "video-studio");
process.env.VIENEU_RUST = path.join(dir, "missing-vieneu");
delete process.env.VIENEU_HOME;
delete process.env.VIENEU_VOICE;
for (const name of ["CHANNELCUE_DB", "CHANNELCUE_SECRET_KEY", "GEMINI_API_KEY", "BACKEND_URL", "CHAT_HUB_DATA"]) delete process.env[name];
process.on("exit", () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* tệp còn bị giữ: hệ điều hành dọn sau */ } });
