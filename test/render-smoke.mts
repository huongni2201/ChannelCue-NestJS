// Dựng thật một MP4 2 giây không giọng đọc bằng Remotion + ffmpeg đi kèm: bắt lỗi mà test giả bộ dựng không thấy.
// Không gọi mạng. Cần `npm run build` trước và máy có Chrome.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const dir = fs.mkdtempSync(path.join(tmpdir(), "cc-render-"));
const spec = path.join(dir, "spec.json"), out = path.join(dir, "out.mp4");
fs.writeFileSync(spec, JSON.stringify({
  projectId: "smoke", format: "9:16", includeSubtitles: true, voiceover: false,
  pauseSeconds: 0, transitionStyle: "auto",
  scenes: [
    { id: "1", duration: 1, narration: "Cảnh đầu", mediaType: "none" },
    { id: "2", duration: 1, narration: "Cảnh cuối", mediaType: "none" },
  ],
}));
try {
  execFileSync(process.execPath, [path.join(root, "dist/backend/modules/video-studio/render-storyboard.mjs"), "--spec", spec, "--out", out],
    { cwd: path.join(root, "backend/modules/video-studio"), env: { ...process.env, VIDEO_STUDIO_DATA: dir }, stdio: "inherit", timeout: 600_000 });
  assert.ok(fs.statSync(out).size > 10_000, "MP4 rỗng hoặc quá nhỏ");
  console.log("Passed real 2s render");
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
